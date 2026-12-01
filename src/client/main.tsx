import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './styles.css';
import { Home } from './pages/Home';
import { Join } from './pages/Join';
import { Play } from './pages/Play';
import { Projector } from './pages/Projector';
import { Gallery } from './pages/Gallery';
import { HostHome, HostDashboard, PinSlips } from './pages/Host';
import { Memories } from './pages/Memories';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/e/:code" element={<Join />} />
        <Route path="/e/:code/play" element={<Play />} />
        <Route path="/e/:code/gallery" element={<Gallery />} />
        <Route path="/e/:code/screen" element={<Projector />} />
        <Route path="/setup" element={<HostHome />} />
        <Route path="/host" element={<HostHome />} />
        <Route path="/m/:key" element={<Memories />} />
        <Route path="/host/:code" element={<HostDashboard />} />
        <Route path="/host/:code/pins" element={<PinSlips />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
