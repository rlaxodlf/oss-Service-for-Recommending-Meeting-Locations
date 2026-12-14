// 일반 모드 일정 격자: 바쁜 시간을 드래그로 칠한다. (학생 모드 시간표 격자에서 강의실 입력을 뺀 버전)
// 사용법: const grid = createBusyGrid(element, { days, startH, endH, onChange });
//         grid.get() → [{ day, start, end }], grid.set(list)
// 조작: 빈 칸 클릭·드래그 = 추가 / 칸의 위·아래 끝을 드래그 = 시간 늘리고 줄이기 (마우스·터치 모두)
//       칸을 누르고 Delete·Backspace = 삭제 / 칸에서 마우스 오른쪽 버튼 = 바로 삭제

function createBusyGrid(root, { days, startH = 9, endH = 23, hourPx = 36, step = 30, onChange = () => {} }) {
  let items = [];
  let selected = -1;

  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const toTime = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  const minToPx = (m) => ((m - startH * 60) / 60) * hourPx;

  // 격자 뼈대와 고치기 영역을 만든다
  const bodyHeight = (endH - startH) * hourPx;
  root.innerHTML = `
    <div class="tt" style="--hour:${hourPx}px; --days:${days.length}">
      <div class="tt-corner"></div>
      ${days.map((d) => `<div class="tt-head">${d}</div>`).join("")}
      <div class="tt-times" style="height:${bodyHeight}px">
        ${Array.from({ length: endH - startH }, (_, i) => `<span style="top:${i * hourPx}px">${startH + i}</span>`).join("")}
      </div>
      ${days.map((d) => `<div class="tt-col" data-day="${d}" style="height:${bodyHeight}px"></div>`).join("")}
    </div>
    <p class="grid-hint">빈 칸을 드래그해서 추가 · 칸의 위·아래 끝을 끌어 시간 조절 · 칸을 누르고 Delete 키 또는 마우스 오른쪽 버튼으로 삭제</p>
    <div class="editor" hidden>
      <div class="editor-head"><span>선택한 일정</span><button class="btn btn-text btn-sm" type="button" data-act="close">완료</button></div>
      <div class="editor-grid">
        <select aria-label="요일">${days.map((d) => `<option>${d}</option>`).join("")}</select>
        <input type="time" step="600" aria-label="시작 시각" />
        <input type="time" step="600" aria-label="끝 시각" />
      </div>
      <div class="editor-actions"><span></span><button class="btn btn-danger-text btn-sm" type="button" data-act="delete">이 일정 지우기</button></div>
    </div>`;

  const cols = [...root.querySelectorAll(".tt-col")];
  const editor = root.querySelector(".editor");
  const [edDay] = editor.querySelectorAll("select");
  const [edStart, edEnd] = editor.querySelectorAll("input");

  function render() {
    cols.forEach((c) => c.querySelectorAll(".block").forEach((b) => b.remove()));
    items.forEach((it, i) => {
      const col = cols.find((c) => c.dataset.day === it.day);
      if (!col || !it.start || !it.end) return;
      const top = Math.max(0, minToPx(toMin(it.start)));
      const b = document.createElement("div");
      b.className = "block busy" + (i === selected ? " selected" : "");
      b.style.top = top + "px";
      b.style.height = Math.max(14, minToPx(toMin(it.end)) - top) + "px";
      b.textContent = "바쁨";
      const time = document.createElement("small");
      time.textContent = it.start + "~" + it.end;
      b.appendChild(time);
      b.tabIndex = 0; // 키보드(Delete·Backspace)를 받으려면 포커스를 받을 수 있어야 한다
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      // select()가 칸을 모두 다시 그려서 포커스가 사라지므로, 누른 칸을 다시 찾아 포커스를 줘야 Delete 키가 먹는다
      b.addEventListener("click", () => {
        select(i);
        root.querySelector(".block.selected")?.focus();
      });
      b.addEventListener("keydown", (e) => {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          removeItem(i);
        }
      });
      b.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        removeItem(i);
      });
      ["top", "bottom"].forEach((edge) => {
        const h = document.createElement("div");
        h.className = "resize-handle " + edge;
        h.addEventListener("pointerdown", (e) => startResize(e, i, edge, b, h));
        b.appendChild(h);
      });
      col.appendChild(b);
    });
    onChange(items);
  }

  function removeItem(i) {
    items.splice(i, 1);
    select(-1);
  }

  // 칸의 위·아래 끝을 끌어 시작·끝 시각을 바꾼다. step(30분) 단위로 맞추고, 최소 한 칸(30분)은 남긴다
  function startResize(e, i, edge, block, handle) {
    e.stopPropagation();
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const col = block.parentElement;
    const orig = { start: toMin(items[i].start), end: toMin(items[i].end) };
    const minAt = (y) => {
      const raw = startH * 60 + ((y - col.getBoundingClientRect().top) / hourPx) * 60;
      return Math.round(raw / step) * step;
    };
    const onMove = (ev) => {
      let m = minAt(ev.clientY);
      let { start, end } = orig;
      if (edge === "top") start = Math.min(Math.max(m, startH * 60), end - step);
      else end = Math.max(Math.min(m, endH * 60), start + step);
      items[i] = { ...items[i], start: toTime(start), end: toTime(end) };
      block.style.top = minToPx(start) + "px";
      block.style.height = Math.max(14, minToPx(end) - minToPx(start)) + "px";
      block.querySelector("small").textContent = items[i].start + "~" + items[i].end;
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      // 끌고 난 뒤 이어서 click이 와도 선택이 바뀌지 않게 한 틱 막는다
      block.addEventListener("click", (ev) => ev.stopImmediatePropagation(), { once: true, capture: true });
      select(i);
      const nb = cols.flatMap((c) => [...c.querySelectorAll(".block.selected")])[0];
      if (nb) nb.focus();
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  }

  function select(i) {
    selected = i;
    editor.hidden = i < 0;
    if (i >= 0) {
      edDay.value = items[i].day; edStart.value = items[i].start; edEnd.value = items[i].end;
    }
    render();
  }

  [edDay, edStart, edEnd].forEach((el) => el.addEventListener("input", () => {
    if (selected < 0) return;
    items[selected] = { day: edDay.value, start: edStart.value, end: edEnd.value };
    render();
  }));
  editor.querySelector("[data-act=close]").addEventListener("click", () => select(-1));
  editor.querySelector("[data-act=delete]").addEventListener("click", () => {
    removeItem(selected);
  });

  // 빈 칸을 누르거나 드래그하면 바쁜 시간이 생긴다. 한 번 누르면 1시간짜리
  let drag = null;
  const slotAt = (col, y) => {
    const min = startH * 60 + Math.floor((y - col.getBoundingClientRect().top) / hourPx * 60 / step) * step;
    return Math.min(Math.max(min, startH * 60), endH * 60 - step);
  };
  const drawGhost = () => {
    drag.ghost.style.top = minToPx(drag.lo) + "px";
    drag.ghost.style.height = minToPx(drag.hi) - minToPx(drag.lo) + "px";
  };

  cols.forEach((col) => {
    col.addEventListener("pointerdown", (e) => {
      if (e.target !== col) return;
      col.setPointerCapture(e.pointerId);
      const s = slotAt(col, e.clientY);
      const ghost = document.createElement("div");
      ghost.className = "ghost";
      col.appendChild(ghost);
      drag = { col, anchor: s, lo: s, hi: s + step, ghost, moved: false };
      drawGhost();
    });
    col.addEventListener("pointermove", (e) => {
      if (!drag || drag.col !== col) return;
      const cur = slotAt(col, e.clientY);
      if (cur !== drag.anchor) drag.moved = true;
      drag.lo = Math.min(drag.anchor, cur);
      drag.hi = Math.max(drag.anchor, cur) + step;
      drawGhost();
    });
    col.addEventListener("pointerup", () => {
      if (!drag || drag.col !== col) return;
      drag.ghost.remove();
      const hi = drag.moved ? drag.hi : Math.min(drag.lo + 60, endH * 60);
      items.push({ day: col.dataset.day, start: toTime(drag.lo), end: toTime(hi) });
      drag = null;
      select(-1);
    });
    col.addEventListener("pointercancel", () => {
      if (drag) { drag.ghost.remove(); drag = null; }
    });
  });

  render();

  return {
    get: () => items.map((it) => ({ ...it })),
    set: (list) => { items = list.map((it) => ({ ...it })); select(-1); },
  };
}
