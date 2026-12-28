// Разбор LUT .cube вне главного потока (интерфейс не замирает на большом 65³); правила — те же parseCube (cube.mjs); и байты текстуры превью
import { parseCube, lutBytes } from "./cube.mjs";
onmessage = ({ data: { id, buf } }) => {
  try { const L = parseCube(new TextDecoder().decode(buf)); L.tex = lutBytes(L); postMessage({ id, L }, [L.d.buffer, L.tex.buffer]); }
  catch (e) { postMessage({ id, err: e.message }); }
};
