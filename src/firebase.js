// src/firebase.js
import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyAQsPtlktLohX4v1Go-YYnr99P4VWCIcko",
  authDomain: "a3-8a3.firebaseapp.com",
  projectId: "a3-8a3",
  storageBucket: "a3-8a3.appspot.com", // ✅ phải là appspot.com
  messagingSenderId: "389126508186",
  appId: "1:389126508186:web:cfe26de017c22529ef1923",
  measurementId: "G-VNY4P9RX26"
};

// Khởi tạo Firebase App
const app = initializeApp(firebaseConfig);

// Firestore + Storage
export const db = getFirestore(app);
export const storage = getStorage(app);
