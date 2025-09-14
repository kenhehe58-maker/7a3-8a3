// src/App.js
import React, { useEffect, useState, useRef } from "react";
import { db, storage } from "./firebase";
import { collection, addDoc, getDocs } from "firebase/firestore";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";

const DESK_COLS = 4; // số cột bàn
const DESK_ROWS = 6; // số bàn mỗi cột
const HALLWAY_COLS = 3; // số cột hành lang
const TOTAL_COLS = DESK_COLS + HALLWAY_COLS; // tổng số cột

const emptyDesk = () => ({ photos: [] });
const emptyHallway = () => ({ photos: [] });
const emptyTeacherDesk = () => ({ photos: [] });

function makeInitialLayout() {
  return {
    desks: Array(DESK_COLS).fill().map(() => Array(DESK_ROWS).fill().map(() => emptyDesk())),
    hallways: Array(HALLWAY_COLS).fill().map(() => emptyHallway()),
    teacherDesk: emptyTeacherDesk(),
  };
}

function storageKeyForClass(className) {
  return `classroom_map_v5_${className}`;
}

export default function ClassroomMapApp() {
  const [activeClass, setActiveClass] = useState("8A3");
  const [classesData, setClassesData] = useState({
    "8A3": makeInitialLayout(),
    "7A3": makeInitialLayout(),
  });
  const [prevClass, setPrevClass] = useState(null);

  // Firebase images list (optional separate gallery)
  const [images, setImages] = useState([]);

  // camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturingDesk, setCapturingDesk] = useState(null); // {col, row, type}
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  // load from localStorage on mount
  useEffect(() => {
    ["8A3", "7A3"].forEach((cn) => {
      const raw = localStorage.getItem(storageKeyForClass(cn));
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          setClassesData((prev) => ({ ...prev, [cn]: parsed }));
        } catch (e) {
          console.warn("Failed to parse stored data for", cn);
        }
      }
    });
    // fetch firebase images (optional gallery)
    fetchImages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // persist on change for active class
  useEffect(() => {
    localStorage.setItem(storageKeyForClass(activeClass), JSON.stringify(classesData[activeClass]));
  }, [classesData, activeClass]);

  // --- Firebase: fetch gallery images (metadata) ---
  async function fetchImages() {
    try {
      const snap = await getDocs(collection(db, "images"));
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setImages(data);
    } catch (err) {
      console.warn("Không lấy được images từ Firestore:", err.message);
    }
  }

  // Hàm upload file (dùng cho input file hoặc lưu ảnh chụp)
  async function uploadFileAndSaveMetadata(blobOrFile, filename) {
    try {
      const path = `images/${activeClass}/${Date.now()}-${filename || "photo"}.jpg`;
      const sRef = storageRef(storage, path);
      await uploadBytes(sRef, blobOrFile);
      const url = await getDownloadURL(sRef);
      // lưu metadata vào Firestore
      await addDoc(collection(db, "images"), { url, path, class: activeClass, ts: new Date().toISOString() });
      await fetchImages();
      return url;
    } catch (err) {
      console.error("Upload lỗi:", err);
      return null;
    }
  }

  // start camera
  async function openCameraForDesk(col, row, type) {
    setCapturingDesk({ col, row, type });
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      // videoRef.current.play(); // autoPlay attribute set in JSX
    } catch (err) {
      alert("Không thể mở camera: " + err.message);
      setCameraOpen(false);
      setCapturingDesk(null);
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
    setCapturingDesk(null);
  }

  // capturePhoto: chụp -> upload lên Firebase (nếu cấu hình) -> lưu metadata vào layout
  async function capturePhoto(status = "clean") {
    if (!videoRef.current || !capturingDesk) return;
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    // Convert to blob
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    const blob = await (await fetch(dataUrl)).blob();

    // upload to firebase storage + firestore (if firebase configured)
    let remoteUrl = null;
    try {
      remoteUrl = await uploadFileAndSaveMetadata(blob, "captured.jpg");
    } catch (e) {
      console.warn("Upload to firebase failed, will fallback to local dataUrl.");
    }

    const photo = {
      url: remoteUrl || dataUrl, // nếu upload fail -> dùng dataUrl
      ts: new Date().toISOString(),
      status,
    };

    setClassesData((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      if (capturingDesk.type === "desk") {
        copy[activeClass].desks[capturingDesk.col][capturingDesk.row].photos.unshift(photo);
      } else if (capturingDesk.type === "hallway") {
        copy[activeClass].hallways[capturingDesk.col].photos.unshift(photo);
      } else if (capturingDesk.type === "teacher") {
        copy[activeClass].teacherDesk.photos.unshift(photo);
      }
      return copy;
    });
    // camera remains open for multiple shots
  }

  function downloadPhoto(url, fileName) {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
  }

  function exportClassData(className) {
    const data = classesData[className];
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${className}_classroom_map.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function importClassData(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        setClassesData((prev) => ({ ...prev, [activeClass]: parsed }));
        alert("Dữ liệu đã được import vào lớp " + activeClass);
      } catch (err) {
        alert("File không hợp lệ: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  function clearDeskPhotos(col, row, type) {
    if (!window.confirm("Xóa tất cả ảnh vị trí này?")) return;
    setClassesData((prev) => {
      const copy = JSON.parse(JSON.stringify(prev));
      if (type === "desk") {
        copy[activeClass].desks[col][row].photos = [];
      } else if (type === "hallway") {
        copy[activeClass].hallways[col].photos = [];
      } else if (type === "teacher") {
        copy[activeClass].teacherDesk.photos = [];
      }
      return copy;
    });
  }

  // Hiệu ứng mờ dần khi đổi lớp
  function getDeskOpacity(col, row) {
    if (!prevClass || prevClass === activeClass) return 1;
    const prevDesk = classesData[prevClass]?.desks?.[col]?.[row];
    const currDesk = classesData[activeClass]?.desks?.[col]?.[row];
    if (prevDesk && prevDesk.photos && prevDesk.photos.length > 0 && currDesk && currDesk.photos && currDesk.photos.length > 0) {
      return 0.4;
    }
    return 1;
  }

  function renderDesk(col, row) {
    const desk = classesData[activeClass].desks[col][row];
    const latest = desk.photos[0];
    const deskBg = latest && latest.url ? "bg-white" : "bg-gray-50";
    const opacity = getDeskOpacity(col, row);
    return (
      <div
        key={`desk-${col}-${row}`}
        className={`border border-gray-300 rounded-xl p-2 flex flex-col items-center cursor-pointer shadow-sm transition duration-300 ${deskBg} hover:scale-105 hover:shadow-lg`}
        style={{ opacity }}
        onClick={() => openCameraForDesk(col, row, "desk")}
      >
        <div className="w-20 h-12 flex items-center justify-center text-lg font-bold text-blue-700">
          <span>🪑</span> HS
        </div>
        <div className="mt-2 text-xs text-gray-600">2 người</div>
        <div className="mt-2 text-xs">
          {latest ? (
            <img src={latest.url} alt="Ảnh bàn" className="w-16 h-10 object-cover rounded mb-1" />
          ) : (
            <div className="text-xs text-gray-400">Chưa có ảnh</div>
          )}
        </div>
      </div>
    );
  }

  function renderHallway(colIdx) {
    const hallway = classesData[activeClass].hallways[colIdx];
    const latest = hallway.photos[0];
    return (
      <div
        key={`hallway-${colIdx}`}
        className={`border border-gray-300 rounded-xl flex flex-col items-center cursor-pointer shadow-sm transition duration-300 bg-gray-50 hover:scale-105 hover:shadow-lg w-20 justify-center`}
        style={{ height: "100%", minHeight: 0, flex: 1, opacity: 1 }}
        onClick={() => openCameraForDesk(colIdx, null, "hallway")}
      >
        <div className="text-lg font-bold text-blue-700 mb-1">🚪 Hành lang</div>
        {latest ? (
          <>
            <img src={latest.url} alt="Ảnh hành lang" className="w-16 h-10 object-cover rounded mb-1" />
            <div className={`text-xs px-2 rounded-full text-white mb-1 ${latest.status === "clean" ? "bg-green-600" : "bg-red-600"}`}>
              {latest.status === "clean" ? "Sạch" : "Bẩn"}
            </div>
          </>
        ) : (
          <div className="text-xs text-gray-400">Chưa có ảnh</div>
        )}
      </div>
    );
  }

  function renderTeacherDesk() {
    const teacherDesk = classesData[activeClass].teacherDesk;
    const latest = teacherDesk.photos[0];
    return (
      <div
        className="border border-blue-300 rounded-2xl p-4 flex flex-col items-center cursor-pointer shadow-lg bg-gradient-to-r from-blue-100 to-white mb-6 hover:scale-105 transition duration-300"
        onClick={() => openCameraForDesk(null, null, "teacher")}
      >
        <div className="text-2xl font-bold text-blue-700 mb-2 flex items-center gap-2">
          <span>👩‍🏫</span> Bàn Giáo Viên
        </div>
        {latest ? (
          <img src={latest.url} alt="Ảnh bàn GV" className="w-24 h-16 object-cover rounded mb-1" />
        ) : (
          <div className="text-xs text-gray-400">Chưa có ảnh</div>
        )}
      </div>
    );
  }

  // Render layout: bàn - hành lang - bàn - hành lang - bàn - hành lang - bàn
  function renderClassroom() {
    const columns = [];
    let deskCol = 0;
    let hallwayCol = 0;
    for (let i = 0; i < TOTAL_COLS; i++) {
      if (i % 2 === 0) {
        columns.push(
          <div key={`col-${deskCol}`} className="flex flex-col gap-4">
            {Array(DESK_ROWS)
              .fill()
              .map((_, rowIdx) => renderDesk(deskCol, rowIdx))}
          </div>
        );
        deskCol++;
      } else {
        columns.push(
          <div key={`hallway-${hallwayCol}`} className="flex flex-col gap-4 justify-center">
            {renderHallway(hallwayCol)}
          </div>
        );
        hallwayCol++;
      }
    }
    return <div className="flex gap-4">{columns}</div>;
  }

  // ---- small helper UI for manual file upload to firebase ----
  async function handleManualFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await uploadFileAndSaveMetadata(file, file.name);
    if (url) alert("Upload thành công!");
  }

  return (
    <div className="min-h-screen font-sans bg-gradient-to-br from-gray-50 via-white to-gray-100 flex flex-col">
      <header className="bg-white shadow-md py-3 px-0 sticky top-0 z-20 w-full">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 mb-2 sm:mb-0">
            <span className="h-9 w-9 sm:h-10 sm:w-10 bg-blue-100 rounded-full flex items-center justify-center text-xl sm:text-2xl mr-2">🏫</span>
            <span className="text-lg sm:text-2xl font-bold text-gray-800 tracking-wide">Classroom Map</span>
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-8 w-full sm:w-auto">
            <nav className="flex gap-3 sm:gap-6 mb-2 sm:mb-0">
              <a href="#" className="text-gray-600 hover:text-blue-600 font-medium text-base sm:text-lg">Home</a>
              <a href="#" className="text-gray-600 hover:text-blue-600 font-medium text-base sm:text-lg">About</a>
              <a href="#" className="text-gray-600 hover:text-blue-600 font-medium text-base sm:text-lg">Contact</a>
            </nav>
            <div className="flex gap-2">
              {["8A3", "7A3"].map((cls) => (
                <button
                  key={cls}
                  className={`px-3 py-1 sm:px-5 sm:py-2 rounded-xl font-bold shadow transition duration-300 text-base sm:text-lg border-2 ${
                    activeClass === cls ? "bg-blue-600 border-blue-800 text-white" : "bg-white border-blue-200 text-blue-700 hover:bg-blue-100"
                  }`}
                  onClick={() => {
                    setPrevClass(activeClass);
                    setActiveClass(cls);
                  }}
                >
                  {cls}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-start pt-5 pb-5">
        <section className="bg-white rounded-xl shadow-lg p-4 sm:p-8 w-full max-w-xl text-center mb-6 sm:mb-8">
          <h2 className="text-lg sm:text-xl font-semibold text-gray-700 mb-3 sm:mb-4">Welcome to Classroom Map</h2>
          <p className="text-gray-500 mb-4 sm:mb-6 text-sm sm:text-base">Ứng dụng quản lý sơ đồ lớp — chụp ảnh bàn, hành lang, bàn GV, lưu và chia sẻ.</p>
        </section>

        {/* Toolbar */}
        <div className="max-w-5xl w-full px-2 sm:px-4 mb-3 sm:mb-4 flex flex-col sm:flex-row items-center gap-2 sm:gap-3">
          <div className="font-semibold text-blue-700 text-base sm:text-lg">Lớp hiện tại: {activeClass}</div>
          <div className="text-xs sm:text-sm text-gray-600">(Nhấp vào bàn/hành lang/bàn GV để chụp ảnh)</div>

          <div className="flex items-center gap-2 ml-0 sm:ml-auto">
            <button className="px-3 py-1 sm:px-4 sm:py-2 bg-blue-100 border border-blue-300 rounded-xl font-semibold shadow hover:bg-blue-200 text-xs sm:text-base" onClick={() => exportClassData(activeClass)}>
              📥 Tải dữ liệu lớp
            </button>

            <label className="px-3 py-1 sm:px-4 sm:py-2 bg-blue-100 border border-blue-300 rounded-xl font-semibold shadow cursor-pointer hover:bg-blue-200 text-xs sm:text-base">
              📤 Import
              <input type="file" accept="application/json" className="hidden" onChange={importClassData} />
            </label>

            <label className="px-3 py-1 sm:px-4 sm:py-2 bg-green-100 border border-green-300 rounded-xl font-semibold shadow cursor-pointer hover:bg-green-200 text-xs sm:text-base">
              ⤴ Upload ảnh (thủ công)
              <input type="file" accept="image/*" className="hidden" onChange={handleManualFile} />
            </label>

            <button
              className="px-3 py-1 sm:px-4 sm:py-2 bg-red-100 border border-red-300 rounded-xl font-semibold shadow hover:bg-red-200 text-xs sm:text-base"
              onClick={() => {
                if (window.confirm("Xóa hết dữ liệu lớp?")) {
                  setClassesData((prev) => ({ ...prev, [activeClass]: makeInitialLayout() }));
                  localStorage.removeItem(storageKeyForClass(activeClass));
                }
              }}
            >
              🗑️ Reset lớp
            </button>
          </div>
        </div>

        <div className="max-w-5xl w-full px-2 sm:px-4">
          {renderTeacherDesk()}
          {renderClassroom()}

          {/* Duty scheduler */}
          <div className="mt-6 sm:mt-8 w-full sm:w-72">
            <div className="bg-white p-2 sm:p-3 rounded shadow-sm">
              <h3 className="font-semibold mb-1 sm:mb-2 text-base sm:text-lg">Hành lang / Lịch trực vệ sinh</h3>
              <p className="text-xs sm:text-sm text-gray-600 mb-1 sm:mb-2">Sử dụng hành lang để phân công trực vệ sinh luân phiên giữa 2 lớp.</p>
              <DutyScheduler classesData={classesData} setClassesData={setClassesData} activeClass={activeClass} />
            </div>
          </div>
        </div>

        {/* Camera modal */}
        {cameraOpen && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-2 sm:p-4 z-50">
            <div className="bg-white rounded-2xl shadow-2xl p-3 sm:p-6 w-full max-w-lg sm:max-w-3xl border-2 border-blue-200">
              <div className="flex flex-col sm:flex-row justify-between items-center mb-3 sm:mb-4 gap-2">
                <div className="font-bold text-base sm:text-lg text-blue-700 flex items-center gap-2">
                  <span>📸</span>{" "}
                  Chụp ảnh -{" "}
                  {capturingDesk && capturingDesk.type === "desk"
                    ? `Bàn ${capturingDesk.col + 1}-${capturingDesk.row + 1}`
                    : capturingDesk && capturingDesk.type === "hallway"
                    ? `Hành lang ${capturingDesk.col + 1}`
                    : "Bàn Giáo Viên"}
                </div>
                <div className="flex gap-2">
                  <button className="px-3 py-1 sm:px-4 sm:py-2 bg-gray-200 rounded-xl font-semibold shadow hover:bg-gray-300 text-xs sm:text-base" onClick={() => stopCamera()}>
                    Đóng
                  </button>
                  <button className="px-3 py-1 sm:px-4 sm:py-2 bg-red-200 rounded-xl font-semibold shadow hover:bg-red-300 text-xs sm:text-base" onClick={() => clearDeskPhotos(capturingDesk.col, capturingDesk.row, capturingDesk.type)}>
                    Xóa ảnh
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 sm:gap-6">
                <div className="flex-1">
                  <video ref={videoRef} className="w-full h-48 sm:h-64 bg-black rounded-xl border-2 border-blue-100" autoPlay playsInline />
                  <div className="mt-2 sm:mt-3 flex gap-2 sm:gap-3">
                    <button className="px-3 py-1 sm:px-4 sm:py-2 bg-green-600 text-white rounded-xl font-semibold shadow hover:bg-green-700 text-xs sm:text-base" onClick={() => capturePhoto("clean")}>
                      Chụp (Sạch)
                    </button>
                    <button className="px-3 py-1 sm:px-4 sm:py-2 bg-red-600 text-white rounded-xl font-semibold shadow hover:bg-red-700 text-xs sm:text-base" onClick={() => capturePhoto("dirty")}>
                      Chụp (Bẩn)
                    </button>
                    <button className="px-3 py-1 sm:px-4 sm:py-2 bg-gray-200 rounded-xl font-semibold shadow hover:bg-gray-300 text-xs sm:text-base" onClick={() => stopCamera()}>
                      Hoàn tất
                    </button>
                  </div>
                </div>

                <div className="w-full sm:w-56">
                  <h4 className="font-bold text-blue-700 mb-1 sm:mb-2 text-base sm:text-lg">Ảnh gần đây</h4>
                  <div className="mt-1 sm:mt-2 max-h-48 sm:max-h-64 overflow-auto">
                    {(() => {
                      let photos = [];
                      if (capturingDesk) {
                        if (capturingDesk.type === "desk") {
                          photos = classesData[activeClass].desks[capturingDesk.col][capturingDesk.row].photos;
                        } else if (capturingDesk.type === "hallway") {
                          photos = classesData[activeClass].hallways[capturingDesk.col].photos;
                        } else if (capturingDesk.type === "teacher") {
                          photos = classesData[activeClass].teacherDesk.photos;
                        }
                      }
                      return photos.length === 0 ? (
                        <div className="text-xs sm:text-sm text-gray-400">Chưa có ảnh</div>
                      ) : (
                        photos.map((p, idx) => (
                          <div key={idx} className="mb-2 sm:mb-3 border-2 border-blue-100 rounded-xl p-1 sm:p-2 bg-blue-50 shadow">
                            <img src={p.url} alt="thumb" className="w-full rounded-xl border border-blue-200" />
                            <div className="flex justify-between items-center mt-1 sm:mt-2">
                              <div className="text-xs text-gray-700">{new Date(p.ts).toLocaleString()}</div>
                              <div className={`text-xs px-2 rounded-full text-white ${p.status === "clean" ? "bg-green-600" : "bg-red-600"}`}>{p.status}</div>
                            </div>
                            <div className="mt-1 sm:mt-2 flex gap-2">
                              <button className="text-xs px-2 py-1 sm:px-3 sm:py-1 bg-gray-100 rounded-xl font-semibold shadow hover:bg-gray-200" onClick={() => downloadPhoto(p.url, `photo-${idx}.jpg`)}>
                                Tải
                              </button>
                            </div>
                          </div>
                        ))
                      );
                    })()}
                  </div>
                </div>
              </div>

              <div className="mt-2 sm:mt-4 text-xs sm:text-sm text-gray-500">Lưu ý: Ảnh sẽ được upload lên Firebase Storage. Nếu upload thất bại sẽ lưu tạm dưới dạng dataURL local.</div>
            </div>
          </div>
        )}
      </main>

      <footer className="bg-white shadow-inner py-3 text-center text-gray-400 text-sm">&copy; {new Date().getFullYear()} Classroom Map</footer>
    </div>
  );
}

// --- DutyScheduler component ---
function DutyScheduler({ classesData, setClassesData, activeClass }) {
  const [dutyList, setDutyList] = useState(() => {
    const raw = localStorage.getItem(`duty_list_${activeClass}`);
    if (raw) return JSON.parse(raw);
    return [
      { date: nextDayIso(0), classOn: activeClass, note: "Ca 1" },
      { date: nextDayIso(1), classOn: activeClass === "8A3" ? "7A3" : "8A3", note: "Ca 2" },
    ];
  });

  useEffect(() => {
    localStorage.setItem(`duty_list_${activeClass}`, JSON.stringify(dutyList));
  }, [dutyList, activeClass]);

  function addEntry() {
    const date = prompt("Nhập ngày (YYYY-MM-DD):", new Date().toISOString().slice(0, 10));
    if (!date) return;
    const note = prompt("Ghi chú (ví dụ: Sáng / Chiều / Ca 1):", "Ca");
    setDutyList((p) => [...p, { date, classOn: activeClass, note }]);
  }

  function removeEntry(idx) {
    if (!window.confirm("Xóa mục trực?")) return;
    setDutyList((p) => p.filter((_, i) => i !== idx));
  }

  return (
    <div>
      <div className="space-y-2">
        {dutyList.length === 0 ? (
          <div className="text-sm text-gray-400">Chưa có lịch trực</div>
        ) : (
          dutyList.map((d, i) => (
            <div key={i} className="flex justify-between items-center border-b pb-1">
              <div>
                <div className="text-sm font-medium">{d.date}</div>
                <div className="text-xs text-gray-500">{d.classOn} — {d.note}</div>
              </div>
              <div>
                <button className="text-xs px-2 py-1 bg-red-100 rounded" onClick={() => removeEntry(i)}>Xóa</button>
              </div>
            </div>
          ))
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <button className="px-3 py-1 bg-blue-600 text-white rounded" onClick={addEntry}>Thêm lịch</button>
        <button className="px-3 py-1 bg-gray-200 rounded" onClick={() => { navigator.clipboard && navigator.clipboard.writeText(JSON.stringify(dutyList)); alert("Đã copy JSON lịch trực"); }}>Sao chép JSON</button>
      </div>
    </div>
  );
}

function nextDayIso(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
