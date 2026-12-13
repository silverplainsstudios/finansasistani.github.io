// "Kalan Para" penceresi: devirli ve sadece bu ay
(() => {
  const TEXT = {
    tr: { open: "💰 Kalan Para", carry: "Devirli", only: "Sadece bu ay", prev: "Geçen aylardan devreden", inc: "Bu ayın geliri", exp: "Bu ayın gideri", left: "Kalan ham para", note: "Bekleyen işlemler dahildir. Devir, kayıtlı ilk işlemden itibaren hesaplanır." },
    de: { open: "💰 Restgeld", carry: "Mit Übertrag", only: "Nur dieser Monat", prev: "Übertrag aus Vormonaten", inc: "Einnahmen des Monats", exp: "Ausgaben des Monats", left: "Verbleibendes Geld", note: "Ausstehende Buchungen sind enthalten. Der Übertrag zählt ab der ersten Buchung." },
    en: { open: "💰 Money Left", carry: "With carry-over", only: "This month only", prev: "Carried over from earlier months", inc: "Income this month", exp: "Expenses this month", left: "Money left", note: "Includes pending items. Carry-over starts at your first recorded transaction." }
  };
  const txt = () => TEXT[state.lang] || TEXT.tr;
  let mode = "carry";

  const nav = document.querySelector(".nav-tab").parentElement;
  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "btn btn-primary btn-sm";
  nav.appendChild(openBtn);

  const modal = document.createElement("div");
  modal.className = "modal-backdrop hidden";
  modal.innerHTML = `<div class="modal-card" style="max-width:460px"><div class="modal-header"><strong id="balTitle"></strong><button type="button" class="icon-btn" data-bal="close">✕</button></div><div id="balBody" style="padding:20px;overflow-y:auto"></div></div>`;
  document.body.appendChild(modal);

  function render() {
    const s = txt();
    const ym = `${state.year}-${String(state.month).padStart(2, "0")}`;
    let carry = 0, inc = 0, exp = 0;
    for (const tx of state.transactions) {
      const m = String(tx.date || "").slice(0, 7);
      if (!m || m > ym) continue;
      const amt = convertCurrencyLocal(Number(tx.amount || 0), tx.currency || "TRY", state.baseCurrency);
      if (m < ym) carry += tx.type === "income" ? amt : -amt;
      else if (tx.type === "income") inc += amt;
      else exp += amt;
    }
    const left = inc - exp + (mode === "carry" ? carry : 0);
    const row = (label, value, big) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--border);${big ? "font-size:1.25rem;font-weight:700" : ""}"><span>${label}</span><span style="${big && value < 0 ? "color:var(--rose)" : ""}">${formatMoney(value)}</span></div>`;
    const tab = (key) => `<button type="button" class="btn btn-sm ${mode === key ? "btn-primary" : "btn-ghost"}" data-bal="${key}">${s[key]}</button>`;
    document.getElementById("balTitle").textContent = `${s.left} • ${String(state.month).padStart(2, "0")}/${state.year}`;
    document.getElementById("balBody").innerHTML =
      `<div style="display:flex;gap:8px;margin-bottom:14px">${tab("carry")}${tab("only")}</div>` +
      (mode === "carry" ? row(s.prev, carry) : "") +
      row(s.inc, inc) + row(s.exp, -exp) + row(s.left, left, true) +
      `<p class="muted-sm" style="margin-top:12px">${s.note}</p>`;
  }

  openBtn.addEventListener("click", () => { render(); modal.classList.remove("hidden"); });
  modal.addEventListener("click", (e) => {
    const action = e.target.dataset.bal;
    if (e.target === modal || action === "close") modal.classList.add("hidden");
    else if (action) { mode = action; render(); }
  });

  const label = () => { openBtn.textContent = txt().open; };
  label();
  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => setTimeout(label, 0)));
})();
