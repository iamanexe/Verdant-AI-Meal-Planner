import {api, session, signedIn} from "./api.js";

const $ = (selector, root = document) => root.querySelector(selector);
const view = $("#view");
const editor = $("#editor");
const nav = $("nav");
const notice = $("#notice");
const routes = ["dashboard", "diary", "planner", "shopping", "profile"];
const number = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});
const fmt = (value) => number.format(value);
const macros = [["protein", "Protein"], ["carbs", "Carbohydrates"], ["fat", "Fat"]];
let selected = localDate();
let offset = 0;
let requestId = 0;
let account;

function esc(value = "") {
  return String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[char]);
}

function localDate(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,"0"), String(now.getDate()).padStart(2,"0")].join("-");
}

function heading(title, copy, action = "") {
  return '<div class="page-heading"><div><h1>' + title + '</h1><p>' + copy + '</p></div>' + action + '</div>';
}

function field(name, label, options = {}) {
  const {value = "", type = "text", required = true, attrs = ""} = options;
  return '<label>' + label + '<input name="' + name + '" type="' + type + '" value="' + esc(value) +
    '" ' + attrs + (required ? " required" : "") + '></label>';
}

function numeric(name, label, value, min, max, step = 1, required = true) {
  return field(name, label, {value, type:"number", required, attrs:"min="+min+" max="+max+" step="+step});
}

function goals(value) {
  const options = [["maintain","Maintain weight"],["lose","Lose weight"],["gain","Gain weight"],["performance","Improve performance"]];
  return '<label>Fitness goal<select name="goal">' + options.map(([key,label]) =>
    '<option value="'+key+'"'+(key === value ? " selected" : "")+'>'+label+'</option>').join("")+'</select></label>';
}

function formValues(form) {
  return Object.fromEntries([...new FormData(form)].map(([key, value]) =>
    [key, form.elements[key].type === "number" ? (value === "" ? null : Number(value)) : value]));
}

function show(message = "", error = false) {
  notice.textContent = message;
  notice.className = message ? (error ? "notice error" : "notice") : "";
}

async function action(control, run, feedback = show) {
  control.disabled = true;
  feedback();
  try {
    await run();
  } catch (error) {
    if (error.status !== 401 || signedIn() || !account) feedback(error.message, true);
  } finally {
    control.disabled = false;
  }
}

function datePicker() {
  return '<label class="date">Diary date<input type="date" value="'+esc(selected)+'" min="0001-01-07" required></label>';
}

function bindDate() {
  $(".date input")?.addEventListener("change", ({target}) => {
    if (!target.value || !target.checkValidity()) return;
    selected = target.value;
    offset = 0;
    render();
  });
}

function auth(register) {
  view.innerHTML = '<section class="auth panel"><p class="eyebrow">Verdant</p>' +
    heading(register ? "Create your account" : "Welcome back", "Track meals, set nutrition goals, and build a meal plan.") +
    '<form>' + field("email","Email",{type:"email",attrs:'autocomplete="email"'}) +
    field("password","Password",{type:"password",attrs:'minlength="12" maxlength="128" autocomplete="'+(register?"new-password":"current-password")+'"'}) +
    '<p class="muted">Use at least 12 characters.</p><button>'+(register?"Create account":"Sign in")+'</button></form>' +
    '<p>'+(register?'Already registered? <a href="#login">Sign in</a>':'New to Verdant? <a href="#register">Create an account</a>')+'</p></section>';
  $("form", view).onsubmit = (event) => {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    action(event.submitter, async () => {
      if (register) {
        await api("/auth/register", "POST", values);
        location.hash = "#login";
        return;
      }
      session((await api("/auth/login", "POST", values)).access_token);
      if (location.hash === "#dashboard") await render();
      else location.hash = "#dashboard";
    });
  };
}

function progress(value, goal) {
  return goal ? '<progress max="'+goal+'" value="'+Math.min(goal,value)+'" aria-label="Goal progress"></progress>' : "";
}

function dashboard({daily, profile, week}) {
  const current = daily.totals;
  const target = profile?.calorie_target;
  const legend = [["calories","Calories"], ...macros];
  view.innerHTML = heading("Nutrition overview","See how your daily intake compares with your goals.",datePicker()) +
    '<section class="summary"><article class="panel calorie"><p class="eyebrow">Daily energy</p><h2>'+fmt(current.calories)+
    ' <small>kcal</small></h2><p>'+(target ? "of "+fmt(target)+" kcal target" : 'Set a target in <a href="#profile">Profile &amp; goals</a>.')+
    '</p>'+progress(current.calories,target)+'</article><div class="macro-grid">'+macros.map(([key,label]) =>
      '<article class="panel macro '+key+'"><h2>'+label+'</h2><strong>'+fmt(current[key])+
      ' <small>g</small></strong><p>'+(profile ? 'of '+fmt(profile[key+"_target"])+' g' : 'Logged today')+'</p>'+
      progress(current[key],profile?.[key+"_target"])+'</article>').join("")+'</div></section>'+
    '<section class="panel chart-panel"><div class="section-heading"><div><h2>Weekly nutrition</h2><p class="muted">Seven days ending on your selected date</p></div>'+
    '<label>Metric<select id="metric">'+legend.map(([key,label]) => '<option value="'+key+'">'+label+'</option>').join("")+
    '</select></label></div><div id="chart"></div></section><a class="button" href="#diary">Open food diary</a>';
  const chart = $("#chart");
  function draw(key) {
    const max = Math.max(1, ...week.map(day => day[key]));
    chart.innerHTML = '<div class="bars">'+week.map(day =>
      '<div class="bar-column"><span>'+fmt(day[key])+'</span><meter min="0" max="'+max+'" value="'+day[key]+
      '" aria-label="'+esc(day.log_date)+'">'+day[key]+'</meter><span>'+esc(day.log_date.slice(5))+'</span></div>').join("")+'</div>';
    if (week.every(day => day[key] === 0)) chart.insertAdjacentHTML("beforeend","<p class='muted'>No intake recorded for this metric.</p>");
  }
  $("#metric").onchange = ({target}) => draw(target.value);
  draw("calories");
  bindDate();
}

function openEditor(entry) {
  editor.innerHTML = '<form><h2 id="editor-title">'+(entry?"Edit food":"Add food")+'</h2><div class="form-grid">'+
    field("name","Food name",{value:entry?.name,attrs:'maxlength="120"'})+
    field("serving","Serving",{value:entry?.serving,attrs:'maxlength="80"'})+
    field("log_date","Date",{value:entry?.log_date || selected,type:"date"})+
    numeric("calories","Calories (kcal)",entry?.calories,0,20000)+macros.map(([key,label]) =>
      numeric(key,label+" (g)",entry?.[key],0,5000,"any")).join("")+
    '</div><p class="error" role="status"></p><div class="actions"><button type="button" class="secondary">Cancel</button><button>Save food</button></div></form>';
  $(".secondary",editor).onclick = () => editor.close();
  $("form",editor).onsubmit = (event) => {
    event.preventDefault();
    const body = formValues(event.currentTarget);
    action(event.submitter, async () => {
      await api("/food-logs"+(entry ? "/"+entry.id : ""),entry?"PUT":"POST",body);
      editor.close();
      selected = body.log_date;
      offset = 0;
      show("Food saved.");
      await render(false);
    }, (message = "") => $(".error",editor).textContent = message);
  };
  editor.showModal();
}

function diary(page) {
  const t = page.totals;
  view.innerHTML = heading("Food diary","Log what you eat and review your daily totals.",datePicker())+
    '<section class="panel"><div class="section-heading"><div><h2>Logged foods</h2><p class="muted">'+fmt(t.calories)+' kcal · '+
    fmt(t.protein)+' g protein · '+fmt(t.carbs)+' g carbs · '+fmt(t.fat)+' g fat</p></div><button id="add-food">Add food</button></div>'+
    (page.items.length ? '<ul class="entries">'+page.items.map(item => '<li><div><strong>'+esc(item.name)+'</strong><p>'+
      esc(item.serving)+' · '+fmt(item.calories)+' kcal · P '+fmt(item.protein)+' g · C '+fmt(item.carbs)+' g · F '+fmt(item.fat)+
      ' g</p></div><div class="actions"><button class="secondary" data-edit="'+item.id+'" aria-label="Edit '+esc(item.name)+
      '">Edit</button><button class="secondary" data-delete="'+item.id+'" aria-label="Delete '+esc(item.name)+'">Delete</button></div></li>').join("")+
      '</ul>' : '<p class="empty">No foods on this page.</p>')+
    '<div class="actions"><button class="secondary" id="sample">Add sample foods</button>'+
    (offset ? '<button class="secondary" id="previous">Previous page</button>' : "")+
    (page.next_offset !== null ? '<button class="secondary" id="next">Next page</button>' : "")+'</div></section>';
  bindDate();
  $("#add-food").onclick = () => openEditor();
  $("#sample").onclick = (event) => action(event.currentTarget, async () => {
    const {added} = await api("/food-logs/sample","POST",{log_date:selected});
    offset = 0;
    show(added ? "Sample foods added." : "Sample foods already exist for this date.");
    await render(false);
  });
  $("#previous")?.addEventListener("click",() => {offset = Math.max(0,offset-10); render();});
  $("#next")?.addEventListener("click",() => {offset = page.next_offset; render();});
  for (const item of page.items) {
    $('[data-edit="'+item.id+'"]').onclick = () => openEditor(item);
    $('[data-delete="'+item.id+'"]').onclick = (event) => {
      if (!confirm("Delete " + item.name + "?")) return;
      action(event.currentTarget, async () => {
        await api("/food-logs/"+item.id,"DELETE");
        if (page.items.length === 1) offset = Math.max(0,offset-10);
        show("Food deleted.");
        await render(false);
      });
    };
  }
}

function preferences(profile, required) {
  const settings = profile || {};
  return numeric("age","Age",settings.age,18,120,1,required)+
    numeric("height_cm","Height (cm)",settings.height_cm,100,250,"any",required)+
    numeric("weight_kg","Weight (kg)",settings.weight_kg,30,400,"any",required)+goals(settings.goal)+
    numeric("calorie_target","Daily calories (kcal)",settings.calorie_target,1200,6000)+
    field("diet","Dietary preferences",{value:settings.diet,required:false,attrs:'maxlength="300"'})+
    field("allergies","Food allergies",{value:settings.allergies,required:false,attrs:'maxlength="300"'})+
    field("restrictions","Other restrictions",{value:settings.restrictions,required:false,attrs:'maxlength="300"'});
}

function profileScreen(profile) {
  view.innerHTML = heading("Profile &amp; goals","Set the targets used by your dashboard and meal planner.")+
    '<section class="panel"><h2>'+esc(account.email)+'</h2><form><div class="form-grid">'+
    field("display_name","Display name",{value:profile?.display_name,attrs:'maxlength="120"'})+
    preferences(profile,false)+numeric("protein_target","Daily protein (g)",profile?.protein_target,1,500)+
    numeric("carbs_target","Daily carbohydrates (g)",profile?.carbs_target,1,900)+
    numeric("fat_target","Daily fat (g)",profile?.fat_target,1,400)+'</div><button>Save settings</button></form></section>';
  $("form",view).onsubmit = (event) => {
    event.preventDefault();
    const body = formValues(event.currentTarget);
    action(event.submitter,async () => {
      await api("/profile","PUT",body);
      $("#account").textContent = body.display_name;
      show("Settings saved.");
    });
  };
}

function planCards(plan) {
  if (!plan) return '<p class="empty">Your generated meals will appear here.</p>';
  return '<section class="panel"><div class="section-heading"><div><h2>Latest meal plan</h2><p class="muted">'+fmt(plan.totals.calories)+
    ' kcal estimated · '+plan.meals.length+' meals</p></div><a href="#shopping">Shopping list</a></div>'+
    '<p>Nutrition values are AI estimates. Check ingredient labels and suitability for allergies before preparing meals.</p>'+
    '<div class="meal-grid">'+plan.meals.map(meal => '<article><h3>'+esc(meal.name)+'</h3><p>'+fmt(meal.calories)+' kcal · '+
      fmt(meal.protein)+' g protein · '+fmt(meal.carbs)+' g carbs · '+fmt(meal.fat)+' g fat</p><h4>Ingredients</h4><ul>'+
      meal.ingredients.map(item => '<li>'+esc(item.name)+' · '+fmt(item.quantity)+' '+esc(item.unit)+'</li>').join("")+
      '</ul><h4>Preparation</h4><ol>'+meal.instructions.map(step => "<li>"+esc(step)+"</li>").join("")+
      "</ol></article>").join("")+'</div></section>';
}

function planner(profile, plan) {
  view.innerHTML = heading("AI meal planner","Generate a one-day menu based on your preferences and goals.")+
    '<section class="panel"><h2>Plan preferences</h2><form><div class="form-grid">'+preferences(profile,true)+
    field("budget","Budget with currency",{attrs:'maxlength="120" placeholder="e.g. INR 600 per day"'})+
    numeric("meal_count","Number of meals",3,1,6)+'</div><label class="consent"><input type="checkbox" required>'+
    ' Send these nutrition preferences to Google Gemini. Free-tier submissions may be used to improve Google products.</label>'+
    '<button>Generate meal plan</button></form></section><div id="plans">'+planCards(plan)+'</div>';
  $("form",view).onsubmit = (event) => {
    event.preventDefault();
    const body = formValues(event.currentTarget);
    const target = $("#plans");
    action(event.submitter,async () => {
      show("Generating meals…");
      const generated = await api("/meal-plans","POST",body,50000);
      if (!target.isConnected) return;
      target.innerHTML = planCards(generated);
      show("Meal plan saved.");
    }, (message,error) => { if (target.isConnected) show(message,error); });
  };
}

function shopping(plan) {
  view.innerHTML = heading("Shopping list","Ingredients consolidated from your latest meal plan.")+
    '<section class="panel">'+(plan ? '<h2>Ingredients</h2><ul class="shopping">'+plan.shopping.map(item =>
      '<li><label><input type="checkbox" data-item="'+item.id+'" '+(item.checked?"checked":"")+
      '><span>'+esc(item.name)+'</span><strong>'+fmt(item.quantity)+' '+esc(item.unit)+'</strong></label></li>').join("")+
      "</ul>" : '<p class="empty">Generate a meal plan to create your shopping list.</p>')+
    '<a href="#planner">Open meal planner</a></section>';
  view.querySelectorAll("[data-item]").forEach(box => box.onchange = () => action(box,async () => {
    const selected = box.checked;
    try {
      await api("/meal-plans/"+plan.id+"/shopping/"+box.dataset.item,"PUT",{checked:selected});
    } catch (error) {
      box.checked = !selected;
      throw error;
    }
  }));
}

async function render(clear = true) {
  const version = ++requestId;
  if (clear) show();
  const page = location.hash.slice(1);
  const route = routes.includes(page) ? page : "dashboard";
  nav.hidden = !signedIn();
  $("#sign-out").hidden = nav.hidden;
  if (!signedIn()) {
    account = null;
    $("#account").textContent = "";
    view.setAttribute("aria-busy","false");
    auth(page === "register");
    return;
  }

  nav.querySelectorAll("a").forEach(link => {
    if (link.hash === "#"+route) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  });
  view.setAttribute("aria-busy","true");
  view.innerHTML = '<p class="empty">Loading workspace…</p>';
  const dayUrl = "/food-logs?log_date="+encodeURIComponent(selected);
  try {
    const [user, profile, data, week] = await Promise.all([
      account || api("/auth/me"),
      ["dashboard","profile","planner"].includes(route) ? api("/profile") : null,
      route === "dashboard" ? api(dayUrl+"&limit=1") :
        route === "diary" ? api(dayUrl+"&limit=10&offset="+offset) :
        ["planner","shopping"].includes(route) ? api("/meal-plans/latest") : null,
      route === "dashboard" ? api("/nutrition/weekly?end="+encodeURIComponent(selected)) : null,
    ]);
    if (version !== requestId) return;
    account = user;
    $("#account").textContent = profile?.display_name || user.email;
    if (route === "dashboard") dashboard({daily:data,profile,week});
    if (route === "diary") diary(data);
    if (route === "profile") profileScreen(profile);
    if (route === "planner") planner(profile,data);
    if (route === "shopping") shopping(data);
  } catch (error) {
    if (version !== requestId) return;
    show(error.message,true);
    view.innerHTML = '<button>Try again</button>';
    $("button",view).onclick = () => render();
  } finally {
    if (version === requestId) view.setAttribute("aria-busy","false");
  }
}

const theme = $("#theme");
function applyTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  theme.setAttribute("aria-pressed", String(dark));
}
const initialTheme = localStorage.getItem("meal-planner-theme");
applyTheme(initialTheme === "dark");
theme.onclick = () => {
  const dark = !document.documentElement.classList.contains("dark");
  applyTheme(dark);
  localStorage.setItem("meal-planner-theme", dark ? "dark" : "light");
};

$("#sign-out").onclick = () => {
  session(null);
  if (editor.open) editor.close();
  location.hash = "#login";
  render();
};
window.addEventListener("session-expired", () => {
  if (editor.open) editor.close();
  location.hash = "#login";
  render();
  show("Your session expired. Sign in again.", true);
});
window.addEventListener("hashchange", () => render());
render();
