(() => {
  const RC = (globalThis.RepostCleanup ??= {})
  RC.panelCss = `
:host { all: initial; display: block; width: 100%; margin: 0 0 20px; color-scheme: dark; }
:host([docked]) { position: fixed; z-index: 2147483000; width: 340px; margin: 0; }
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
.panel {
  --bg: #17191c; --raised: #212429; --line: #363b42; --text: #f3f5f6; --dim: #adb5bd; --teal: #1ee3cf; --ink: #06201d; --amber: #ffc861;
  font: 400 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--text);
  background: var(--bg); border: 1px solid var(--line); border-radius: 14px; padding: 18px 20px;
}
:host([docked]) .panel { padding: 14px; box-shadow: 0 8px 28px rgb(0 0 0 / .55); }
h2, h3, p, ul { margin: 0; padding: 0; }
h2 { font-size: 17px; font-weight: 650; line-height: 1.3; }
h3 { font-size: 15px; font-weight: 650; }
h2:focus, h3:focus { outline: none; }
.dim { color: var(--dim); }
.head { display: flex; align-items: center; gap: 12px; }
.head h2 { flex: 1; }
.count { color: var(--teal); font-weight: 650; font-variant-numeric: tabular-nums; }
.tabs { display: flex; gap: 4px; margin: 14px 0 16px; border-bottom: 1px solid var(--line); }
.tabs button { background: none; border: 0; border-bottom: 2px solid transparent; border-radius: 6px 6px 0 0; color: var(--dim); padding: 9px 14px; margin-bottom: -1px; }
.tabs button:hover:not(:disabled) { color: var(--text); border-color: transparent; }
.tabs button[aria-selected=true], .tabs button[aria-selected=true]:hover:not(:disabled) { color: var(--text); border-bottom-color: var(--teal); }
.stack { display: grid; gap: 12px; justify-items: start; }
.stack > * { max-width: 100%; }
.wide { width: 100%; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
button, .file { font: inherit; font-weight: 600; color: var(--text); background: var(--raised); border: 1px solid var(--line); border-radius: 9px; padding: 8px 14px; cursor: pointer; transition: background-color .15s, border-color .15s; }
button:hover:not(:disabled), .file:hover { border-color: var(--teal); }
button.main { background: var(--teal); border-color: var(--teal); color: var(--ink); }
button.main:hover:not(:disabled) { background: #5cf0e1; }
button.remove { background: #d3203c; border-color: #d3203c; color: #fff; }
button.remove:hover:not(:disabled) { background: #b81832; border-color: #fff; }
button.quiet { background: none; border-color: transparent; color: var(--dim); }
button:disabled { opacity: .45; cursor: not-allowed; }
:focus-visible, .file:focus-within { outline: 3px solid var(--teal); outline-offset: 2px; }
button.main:focus-visible, button.remove:focus-visible { outline-color: #fff; }
.note { background: var(--raised); border-radius: 9px; padding: 10px 12px; }
.warn { color: var(--amber); }
fieldset { border: 0; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
fieldset:disabled { opacity: .5; }
legend { padding: 0; margin-bottom: 6px; font-weight: 600; }
label { cursor: pointer; }
input[type=radio] { accent-color: var(--teal); width: 16px; height: 16px; margin: 0 6px 0 0; vertical-align: -3px; }
input[type=date] { font: inherit; color: var(--text); background: var(--raised); border: 1px solid var(--line); border-radius: 8px; padding: 5px 8px; }
.file input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.list { width: 100%; max-height: 264px; overflow: auto; list-style: none; border: 1px solid var(--line); border-radius: 9px; }
.list li { display: flex; align-items: center; gap: 10px; padding: 7px 12px; border-top: 1px solid var(--line); }
.list li:first-child { border-top: 0; }
.list .who { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list .when { font-variant-numeric: tabular-nums; }
.list .hit { color: var(--teal); font-weight: 600; }
.thumb { display: block; width: 30px; height: 40px; border-radius: 5px; object-fit: cover; background: #30353c; flex: none; }
.grid { width: 100%; max-height: 380px; overflow: auto; list-style: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 12px; padding: 4px; }
.grid .thumb { width: 100%; height: auto; aspect-ratio: 3 / 4; border-radius: 8px; }
.grid span { display: block; font-size: 12px; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 4px; }
.keep { padding-left: 18px; }
.bar { width: 100%; height: 8px; border-radius: 4px; background: #30353c; overflow: hidden; }
.bar i { display: block; height: 100%; background: var(--teal); transition: width .3s; }
.tally { display: flex; flex-wrap: wrap; gap: 4px 16px; font-variant-numeric: tabular-nums; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; } }
@media (forced-colors: active) { .bar { border: 1px solid; } .bar i { background: Highlight; } .tabs button[aria-selected=true] { border-bottom-color: Highlight; } }
`
  RC.checkCss = `
:host { all: initial; position: absolute; top: 8px; left: 8px; z-index: 3; color-scheme: dark; }
label { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 9px; background: rgb(23 25 28 / .88); cursor: pointer; }
input { appearance: none; width: 20px; height: 20px; margin: 0; border: 2px solid #f3f5f6; border-radius: 5px; cursor: pointer; display: grid; place-items: center; }
input:checked { background: #1ee3cf; border-color: #1ee3cf; }
input:checked::before { content: ""; width: 5px; height: 10px; border: solid #06201d; border-width: 0 2.5px 2.5px 0; transform: translateY(-1px) rotate(45deg); }
input:focus-visible { outline: 3px solid #1ee3cf; outline-offset: 5px; }
@media (forced-colors: active) { input { appearance: auto; } }
`
})()
