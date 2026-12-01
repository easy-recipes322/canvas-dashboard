import { HashRouter, Routes, Route } from 'react-router-dom';
import { DashboardPage } from './components/dashboard/DashboardPage';
import { EditorPage } from './components/editor/EditorPage';

import { HeadlessRenderer } from './components/editor/HeadlessRenderer';

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/editor/:id" element={<EditorPage />} />
        <Route path="/renderer/:id" element={<HeadlessRenderer />} />
        <Route path="*" element={<DashboardPage />} />
      </Routes>
    </HashRouter>
  );
}
