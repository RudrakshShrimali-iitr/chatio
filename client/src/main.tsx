import React from 'react'
import { createRoot } from 'react-dom/client';
import './index.css'
import App from './App.tsx'
import Login from './login.tsx';
import Signup from './signup.tsx';
import {BrowserRouter as Router, Routes,Route, Navigate}  from 'react-router-dom'
import AuthRoute from './AuthRoute.tsx';
import JoinGroup from './JoinGroup.tsx';

import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";

const firebaseConfig = {
  apiKey: "AIzaSyD9qaveDp1vOgKe0xDJPNj8GpWcllwDaNs",
  authDomain: "chatio-23835.firebaseapp.com",
  projectId: "chatio-23835",
  storageBucket: "chatio-23835.firebasestorage.app",
  messagingSenderId: "377939867391",
  appId: "1:377939867391:web:67b2d612a8da26bd62feca",
  measurementId: "G-7WHM5NFEEJ"
};


const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
   <Router>
    <Routes>  
      <Route path="/" element={<AuthRoute><App/></AuthRoute>} />
      
<Route path="/join/:code" element={<AuthRoute><JoinGroup /></AuthRoute>} />
      <Route path="login" element={<Login/>} />
      <Route path="signup" element={<Signup/>} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
   </Router>
  </React.StrictMode>,
)
