import React from 'react';
import { Routes, Route, Link } from 'react-router-dom';
import { TrainerPage } from './pages/TrainerPage';
import { StudiesPage } from './pages/StudiesPage';

function App() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="title-container">
          <span className="title-icon">♛</span>
          <h1 className="app-title">Chess Trainer</h1>
        </div>
        <nav className="main-nav">
          <Link to="/" className="nav-item">Entrenador</Link>
          <Link to="/estudios" className="nav-item">Gestión de Estudios</Link>
          <a href="#" className="nav-item disabled">Ayuda</a>
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<TrainerPage />} />
        <Route path="/estudios" element={<StudiesPage />} />
      </Routes>
    </div>
  );
}

export default App;
