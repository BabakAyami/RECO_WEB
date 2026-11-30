// Presentation only: receives a configured dashboard, never uploaded files.
export function createDashboardViewer() {
  const home = document.getElementById("homeView");
  const view = document.getElementById("dashboardView");
  const frame = document.getElementById("dashboardFrame");
  const title = document.getElementById("dashboardTitle");
  const status = document.getElementById("dashboardLoadStatus");
  const back = document.getElementById("dashboardBack");
  const frameWrap = frame.parentElement;
  let activeId = null;
  let opener = null;
  let homeScroll = 0;

  frame.addEventListener("load", () => {
    if (!activeId) return;
    frameWrap.setAttribute("aria-busy", "false");
    status.textContent = "داشبورد نمونه — داده‌های از پیش تعبیه‌شده";
  });
  frame.addEventListener("error", () => {
    if (!activeId) return;
    frameWrap.setAttribute("aria-busy", "false");
    status.textContent = "بارگذاری داشبورد انجام نشد؛ به فایل‌ها بازگردید و دوباره تلاش کنید.";
  });

  function close() {
    if (!activeId) return;
    activeId = null;
    frame.removeAttribute("src");
    frameWrap.setAttribute("aria-busy", "false");
    view.hidden = true;
    home.hidden = false;
    document.body.classList.remove("view-dashboard");
    window.scrollTo(0, homeScroll);
    if (opener && !opener.disabled) opener.focus({ preventScroll: true });
    opener = null;
  }

  back.addEventListener("click", close);
  document.querySelector("[data-home-link]").addEventListener("click", event => {
    if (!activeId) return;
    event.preventDefault();
    close();
    window.scrollTo(0, 0);
  });
  document.querySelectorAll(".header-nav a").forEach(link => {
    link.addEventListener("click", close);
  });

  return {
    get activeId() { return activeId; },
    open(option, displayName, trigger) {
      activeId = option.id;
      opener = trigger;
      homeScroll = window.scrollY;
      title.textContent = displayName;
      frame.title = displayName + " — داشبورد نمونه";
      status.textContent = "در حال بارگذاری داشبورد نمونه...";
      frameWrap.setAttribute("aria-busy", "true");
      home.hidden = true;
      view.hidden = false;
      document.body.classList.add("view-dashboard");
      frame.src = option.dashboardPath;
      window.scrollTo(0, 0);
      back.focus({ preventScroll: true });
    },
    close
  };
}
