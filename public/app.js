// 화면은 서버가 다 그리고, 이 파일은 편의 기능만: 업종 목록 바꾸기, 이름 자동완성, 체크리스트 요약.
(function () {
  var pairsEl = document.getElementById("pairs");
  var region = document.getElementById("f-region");
  var cat = document.getElementById("f-cat");
  var name = document.getElementById("f-name");
  var sugg = document.getElementById("f-sugg");
  var names = [];
  var pairs = pairsEl ? JSON.parse(pairsEl.textContent) : {};

  function fillCats() {
    if (!region || !cat) return;
    var keep = cat.value;
    var list = ((pairs.regions || {})[region.value] || []).map(function (i) { return pairs.cats[i]; });
    cat.innerHTML = "";
    list.forEach(function (p) {
      var o = document.createElement("option");
      o.value = p[0]; o.textContent = p[1];
      if (p[0] === keep) o.selected = true;
      cat.appendChild(o);
    });
    loadNames();
  }

  function loadNames() {
    names = [];
    if (!region || !cat || !cat.value) return;
    fetch("/api/names?region=" + encodeURIComponent(region.value) + "&category=" + encodeURIComponent(cat.value))
      .then(function (r) { return r.ok ? r.json() : { names: [] }; })
      .then(function (j) { names = j.names || []; })
      .catch(function () { names = []; });
  }

  function norm(s) { return s.toLowerCase().replace(/[\s()·.,'"-]+/g, ""); }

  function show() {
    if (!sugg || !name) return;
    var q = norm(name.value);
    sugg.innerHTML = "";
    if (q.length < 1) { sugg.hidden = true; return; }
    var hits = names.filter(function (n) { return norm(n.name).indexOf(q) >= 0; }).slice(0, 8);
    hits.forEach(function (n) {
      var li = document.createElement("li");
      li.setAttribute("role", "option");
      li.textContent = n.name;
      var sm = document.createElement("small");
      sm.textContent = "최근 4주 AI " + n.ais + "개 답에 나왔어요";
      li.appendChild(sm);
      li.addEventListener("mousedown", function (e) {
        e.preventDefault();
        name.value = n.name;
        sugg.hidden = true;
      });
      sugg.appendChild(li);
    });
    sugg.hidden = hits.length === 0;
  }

  if (region) region.addEventListener("change", fillCats);
  if (cat) cat.addEventListener("change", loadNames);
  if (name) {
    name.addEventListener("input", show);
    name.addEventListener("blur", function () { setTimeout(function () { sugg.hidden = true; }, 100); });
    loadNames();
  }

  // 0번 가게 체크리스트: '없어요'·'모르겠어요'를 고른 곳의 할 일을 모은다
  var sum = document.getElementById("sum");
  if (sum) {
    document.addEventListener("change", function () {
      var ol = sum.querySelector("ol");
      ol.innerHTML = "";
      document.querySelectorAll(".chk").forEach(function (c) {
        var v = c.querySelector("input:checked");
        if (v && v.value !== "yes") {
          var li = document.createElement("li");
          li.textContent = c.getAttribute("data-todo") + (v.value === "unk" ? " (먼저 있는지 확인)" : "");
          ol.appendChild(li);
        }
      });
      sum.hidden = ol.children.length === 0;
    });
  }
})();

// 출처 표시를 누르면 어느 API 어느 칸인지 바로 아래에 펼친다 (휴대폰은 title이 안 보여서)
document.addEventListener("click", function (e) {
  var t = e.target;
  if (!t || !t.classList || !t.classList.contains("tag")) return;
  var next = t.nextElementSibling;
  if (next && next.classList.contains("tip")) { next.remove(); return; }
  var tip = document.createElement("span");
  tip.className = "tip";
  tip.textContent = t.getAttribute("title");
  t.insertAdjacentElement("afterend", tip);
});

// 휴대폰에서 출석부 표는 최근 주가 보이게 오른쪽 끝에서 시작
document.querySelectorAll(".scroll[data-end]").forEach(function (el) { el.scrollLeft = el.scrollWidth; });

// 다시 온 사람: 이 휴대폰이 지난번 본 측정 주를 기억해 '그 뒤로 바뀐 것' 링크를 띄운다 (서버에는 안 보냄)
(function () {
  var v = document.getElementById("visit");
  var back = document.getElementById("back");
  if (!v) return;
  var key = "aic-seen:" + v.getAttribute("data-key");
  var week = v.getAttribute("data-week");
  var params = new URLSearchParams(location.search);
  try {
    var prev = localStorage.getItem(key);
    if (back && prev && /^\d{4}-\d{2}-\d{2}$/.test(prev) && prev < week && !params.has("seen")) {
      params.set("seen", prev);
      var a = document.createElement("a");
      a.href = location.pathname + "?" + params.toString();
      a.textContent = "지난번 본 " + Number(prev.slice(5, 7)) + "/" + Number(prev.slice(8, 10)) + " 이후 바뀐 AI 보기";
      back.appendChild(a);
      back.hidden = false;
    }
    if (!prev || prev < week) localStorage.setItem(key, week);
  } catch (e) { /* 저장 막힌 브라우저 */ }
})();
