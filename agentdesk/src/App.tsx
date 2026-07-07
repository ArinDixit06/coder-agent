import React from 'react';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import { LicenseGate } from './components/LicenseGate';
import { Home } from './pages/Home';
import { Session } from './pages/Session';
import { History } from './pages/History';
import { Settings } from './pages/Settings';

function App() {
  return (
    <Router>
      <div className="flex h-screen w-screen bg-background text-textMain overflow-hidden font-sans">
        {/* Main Application Layout */}
        <Sidebar />

        <main className="flex-1 flex flex-col min-w-0 h-full relative">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/session/:id" element={<Session />} />
            <Route path="/history" element={<History />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>

        {/* Security / Paid Licensing Overlay Block */}
        <LicenseGate />
      </div>
    </Router>
  );
}

export default App;
