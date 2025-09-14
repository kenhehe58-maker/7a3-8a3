import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import ClassroomMapApp from "./App";
import reportWebVitals from "./reportWebVitals"; // thêm dòng này

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <ClassroomMapApp />
  </React.StrictMode>
);

// Nếu muốn log hiệu năng ra console
reportWebVitals();
