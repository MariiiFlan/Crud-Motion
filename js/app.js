import { signUp, logIn, logOut, friendlyAuthError, addExpense, removeExpense, startFirebase } from "./firebase.js";
import{initMonthlyChart} from "./monthly-chart.js";
import { CATEGORIES, getState, setState, subscribe, money, todayString, monthKey, shortDate } from "./helpers.js";

const ADDED_FLASH_MS = 1400;

const categoryOptions = () => CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join("");

function initHeader() {
  const search = document.querySelector(".search");
  const select = document.querySelector(".category-select");

  select.innerHTML = '<option value="all">All categories</option>' + categoryOptions();

  search.addEventListener("input", () => setState({ search: search.value.trim().toLowerCase() }));
  select.addEventListener("change", () => setState({ category: select.value }));
}

let openAuthModal = () => {};

function initAuthModal() {
  const dialog = document.querySelector(".auth-dialog");
  const form = dialog.querySelector(".auth-form");
  const title = dialog.querySelector(".auth-title");
  const submit = dialog.querySelector(".auth-submit");
  const switchText = dialog.querySelector(".auth-switch-text");
  const switchBtn = dialog.querySelector(".auth-switch");
  const errorBox = dialog.querySelector(".auth-error");
  const authBtn = document.querySelector(".auth-button");
  const userLabel = document.querySelector(".user-label");
  let mode = "login";

  const setMode = (next) => {
    mode = next;
    const isLogin = mode === "login";
    title.textContent = isLogin ? "Log in" : "Create account";
    submit.textContent = isLogin ? "Log in" : "Sign up";
    switchText.textContent = isLogin ? "No account yet?" : "Already have an account?";
    switchBtn.textContent = isLogin ? "Sign up" : "Log in";
    form.password.autocomplete = isLogin ? "current-password" : "new-password";
    errorBox.textContent = "";
  };

  openAuthModal = (next = "login") => {
    form.reset();
    setMode(next);
    dialog.showModal();
    form.email.focus();
  };

  switchBtn.addEventListener("click", () => setMode(mode === "login" ? "signup" : "login"));
  dialog.querySelector(".auth-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.textContent = "";
    submit.disabled = true;
    try {
      const email = form.email.value.trim();
      const password = form.password.value;
      if (mode === "login") await logIn(email, password);
      else await signUp(email, password);
      dialog.close();
    } catch (err) {
      errorBox.textContent = friendlyAuthError(err);
    } finally {
      submit.disabled = false;
    }
  });

  authBtn.addEventListener("click", () => {
    if (authBtn.dataset.state === "in") logOut();
    else openAuthModal("login");
  });

  subscribe(({ user }) => {
    const signedIn = Boolean(user);
    authBtn.dataset.state = signedIn ? "in" : "out";
    authBtn.textContent = signedIn ? "Log out" : "Log in";
    userLabel.textContent = signedIn ? user.email : "";
    userLabel.hidden = !signedIn;
  });
}

function initExpenseForm() {
  const form = document.querySelector(".expense-form");
  const button = form.querySelector(".add-button");
  const status = form.querySelector(".form-status");

  const setError = (name, message) => {
    const field = form.querySelector(`[name="${name}"]`);
    const box = form.querySelector(`[data-error-for="${name}"]`);
    field.classList.toggle("is-invalid", Boolean(message));
    field.setAttribute("aria-invalid", message ? "true" : "false");
    box.textContent = message || "";
  };

  const validate = () => {
    const amount = parseFloat(form.amount.value);
    const merchant = form.merchant.value.trim();
    const date = form.date.value;
    const errors = {
      amount: !(amount > 0) ? "Enter an amount above 0" : "",
      merchant: !merchant ? "Where did you spend it?" : "",
      date: !date ? "Pick a date" : ""
    };
    Object.entries(errors).forEach(([name, msg]) => setError(name, msg));
    if (Object.values(errors).some(Boolean)) return null;
    return {
      amount: Math.round(amount * 100) / 100,
      category: form.category.value,
      merchant,
      date,
      note: form.note.value.trim()
    };
  };

  form.category.innerHTML = categoryOptions();
  form.date.value = todayString();

  ["amount", "merchant", "date"].forEach((name) => {
    form[name].addEventListener("input", () => setError(name, ""));
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const expense = validate();
    if (!expense) return;
    if (!getState().user) {
      openAuthModal("login");
      return;
    }
    button.disabled = true;
    status.textContent = "";
    try {
      await addExpense(expense);
      const keepCategory = form.category.value;
      form.reset();
      form.category.value = keepCategory;
      form.date.value = todayString();
      button.textContent = "Added";
      setTimeout(() => { button.textContent = "Add expense"; }, ADDED_FLASH_MS);
      form.amount.focus();
    } catch (err) {
      status.textContent = "Couldn't save that. Try again.";
    } finally {
      button.disabled = false;
    }
  });
}

function initQuickStats() {
  const card = document.querySelector(".stats");
  const el = (sel) => card.querySelector(sel);
  const scope = el(".stats-scope");

  subscribe(({ expenses, category }) => {
    const month = monthKey();
    const list = expenses.filter((e) =>
      e.date && e.date.startsWith(month) && (category === "all" || e.category === category)
    );
    const sum = list.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const top = list.reduce((best, e) => (!best || e.amount > best.amount ? e : best), null);
    const count = list.length;

    scope.textContent = new Date().toLocaleDateString("en-US", { month: "long" }) +
      (category === "all" ? "" : ` · ${category}`);

    el('[data-stat="total"]').textContent = money(sum);
    el('[data-stat-sub="total"]').textContent = count === 1 ? "1 expense" : `${count} expenses`;
    el('[data-stat="biggest"]').textContent = money(top ? top.amount : 0);
    el('[data-stat-sub="biggest"]').textContent = top ? `${top.merchant}, ${shortDate(top.date)}` : "Nothing yet";
    el('[data-stat="average"]').textContent = money(count ? sum / count : 0);
  });
}

const RECENT_DAYS = 30;

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
);

function searchText(e) {
  const [, m, d] = (e.date || "").split("-").map(Number);
  return [e.merchant, e.note, e.category, e.date, e.date && shortDate(e.date), `${m}/${d}`]
    .join(" ")
    .toLowerCase();
}

function initRecentExpenses() {
  const card = document.querySelector(".recent");
  const body = card.querySelector(".recent-body");
  const table = card.querySelector(".recent-table");
  const empty = card.querySelector(".recent-empty");
  const scope = card.querySelector(".recent-scope");

  body.addEventListener("click", async (e) => {
    const btn = e.target.closest(".row-delete");
    if (!btn) return;
    const row = btn.closest("tr");
    if (!confirm(`Delete ${row.dataset.label}?`)) return;
    btn.disabled = true;
    try {
      await removeExpense(btn.dataset.id);
    } catch (err) {
      btn.disabled = false;
      alert("Couldn't delete that. Try again.");
    }
  });

  subscribe(({ user, expenses, search, category }) => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - RECENT_DAYS);
    const cutoffKey = cutoff.toISOString().slice(0, 10);

    const list = expenses.filter((e) => {
      if (category !== "all" && e.category !== category) return false;
      if (search) return searchText(e).includes(search);
      return e.date >= cutoffKey;
    });

    const count = list.length === 1 ? "1 expense" : `${list.length} expenses`;
    scope.textContent = search ? `${count} matching "${search}"` : `${count} in the last ${RECENT_DAYS} days`;

    body.innerHTML = list.map((e) => `
      <tr data-label="${escapeHtml(`${e.merchant}, ${money(e.amount)}`)}">
        <td class="muted">${shortDate(e.date)}</td>
        <td class="strong">${escapeHtml(e.merchant)}</td>
        <td>${escapeHtml(e.category)}</td>
        <td class="muted note-cell">${escapeHtml(e.note)}</td>
        <td class="num strong">${money(e.amount)}</td>
        <td class="actions"><button class="row-delete" type="button" data-id="${e.id}" aria-label="Delete ${escapeHtml(e.merchant)}">Delete</button></td>
      </tr>`).join("");

    const none = list.length === 0;
    table.hidden = none;
    empty.hidden = !none;
    empty.textContent = !user
      ? "Log in to see your expenses."
      : search
        ? "Nothing matches that search."
        : "No expenses in the last 30 days. Add one above.";
  });
}

initHeader();
initAuthModal();
initExpenseForm();
initQuickStats();
initRecentExpenses();
initMonthlyChart();
startFirebase();
