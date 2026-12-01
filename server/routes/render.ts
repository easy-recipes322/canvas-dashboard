import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import puppeteer from 'puppeteer';
import { fileURLToPath } from 'url';
import fs from 'fs';
import db from '../db/connection.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/*
  POST /api/render — Switchboard-compatible Server-Side Image Generation
  
  Uses Puppeteer to capture a pixel-perfect headless rendering of the exact
  template layout with elements replaced.
*/
router.post('/', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const { template: apiName, sizes, elements: globalOverrides } = req.body;

  if (!apiName) {
    res.status(400).json({ success: false, error: 'template is required' });
    return;
  }

  if (!sizes || !Array.isArray(sizes) || sizes.length === 0) {
    res.status(400).json({ success: false, error: 'sizes array is required' });
    return;
  }

  // Look up the template
  const row = db.prepare('SELECT * FROM templates WHERE api_name = ?').get(apiName) as any;
  if (!row) {
    res.status(404).json({ success: false, error: `Template '${apiName}' not found` });
    return;
  }

  // 1. Create render job record
  const jobId = uuidv4();
  db.prepare(`
    INSERT INTO render_jobs (id, template_id, request_body, status)
    VALUES (?, ?, ?, 'processing')
  `).run(jobId, row.id, JSON.stringify(req.body));

  // Determine Frontend URL (same unified server running on APP_PORT / 3000)
  const localPort = Number(process.env.APP_PORT) || 3000;
  const FRONTEND_URL = process.env.FRONTEND_URL || `http://127.0.0.1:${localPort}`;

  let browser;
  try {
    // 2. Launch Puppeteer Headless Browser
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'] // Required for Ubuntu/Hetzner server deployment
    });

    const sizeResults = [];

    // 3. Process each size linearly
    for (let i = 0; i < sizes.length; i++) {
      const { width, height } = sizes[i];
      const page = await browser.newPage();
      
      // Ensure the browser viewport is exactly large enough to see the whole requested artwork
      await page.setViewport({ width, height: height + 100, deviceScaleFactor: 1 });

      // Navigate to internal headless react route
      const headlessUrl = `${FRONTEND_URL}/#/renderer/${jobId}?sizeIndex=${i}`;
      await page.goto(headlessUrl, { waitUntil: 'networkidle0' });

      // Wait for React to signal that all web fonts and remote images are magically painted!
      await page.waitForFunction('window.__RENDER_READY === true', { timeout: 15000 });

      // Select the exact DOM element and trigger the screenshot
      const element = await page.$('#headless-artboard');
      if (!element) throw new Error('Headless artboard failed to render in the DOM');

      const filename = `${jobId}_${width}x${height}.png`;
      const renderDir = path.join(__dirname, '..', '..', 'renders');
      const outputPath = path.join(renderDir, filename);

      if (!fs.existsSync(renderDir)) {
        fs.mkdirSync(renderDir, { recursive: true });
      }

      await element.screenshot({ path: outputPath, type: 'png' });
      await page.close();

      sizeResults.push({
        size: { width, height },
        success: true,
        url: `/renders/${filename}`, // Returns relative path to the image
        warnings: [],
      });
    }

    await browser.close();

    const duration = Date.now() - startTime;

    // 4. Update Database
    db.prepare(`
      UPDATE render_jobs SET status = 'completed', result_urls = ?, duration_ms = ?
      WHERE id = ?
    `).run(JSON.stringify(sizeResults.map(r => r.url)), duration, jobId);

    // 5. Return success exactly like Switchboard does
    res.json({
      success: true,
      duration,
      renderJobId: jobId,
      sizes: sizeResults,
      warnings: [],
    });

  } catch (err: any) {
    if (browser) await browser.close().catch(() => {});
    
    // Log failure
    db.prepare(`
      UPDATE render_jobs SET status = 'failed', error = ?, duration_ms = ?
      WHERE id = ?
    `).run(err.message, Date.now() - startTime, jobId);

    res.status(500).json({ success: false, error: err.message, renderJobId: jobId });
  }
});

export default router;
