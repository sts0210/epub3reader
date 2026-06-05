import { BrowserRouter, Route, Routes } from "react-router-dom";
import Library from "./components/Library";
import Reader from "./components/Reader";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Library />} />
        <Route path="/read/:bookId" element={<Reader />} />
      </Routes>
    </BrowserRouter>
  );
}
