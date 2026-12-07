// MEGA отдаёт браузеру дерево файлов из своего кэша (по заголовку User-Agent браузера; замер 12-07: браузер видел
// «Исходники» недельной давности, программа на сервере — настоящие). Официальный сайт MEGA так же получает кэш и потом
// догоняет его изменениями. Здесь то же: с номера дерева (sn) запрашиваем изменения «sc», пока сервер не скажет «всё»,
// и отдаём их обработчику megajs (новые, удалённые, перемещённые, переименованные файлы).
export async function catchUp(st, max = 60) {
  let sn = st.treeSn, n = 0;
  if (!sn || !st.sid) return 0;
  const gw = (st.api && st.api.gateway) || "https://g.api.mega.co.nz/";
  for (let i = 0, retry = 0; i < max; i++) {
    const r = await fetch(`${gw}sc?${new URLSearchParams({ sn, ssl: 1, sid: st.sid })}`, { method: "POST" }).then((x) => x.json());
    if (typeof r === "number") { if (r === -3 && retry < 5) { await new Promise((ok) => setTimeout(ok, 1000 * ++retry)); i--; continue; } throw new Error("MEGA: не удалось получить изменения (" + r + ")"); }
    const a = r.a || [];
    if (a.length) { st.api.emit("sc", a); n += a.length; }
    if (r.sn) sn = r.sn;
    if (r.w || !a.length) break;   // «w» — дальше только ждать новых: всё получено
  }
  st.treeSn = sn;
  return n;
}
