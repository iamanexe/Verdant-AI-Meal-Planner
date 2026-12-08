const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");

const origin = process.env.TEST_BASE_URL || "http://127.0.0.1:8187";
const password = "browser-qa-passphrase-12345";

async function run(browser, viewport, label) {
  const context = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  const exceptions = [];
  const nav = page.getByRole("navigation", {name:"Main navigation"});
  page.on("pageerror", error => exceptions.push(error.message));
  page.on("dialog", dialog => dialog.accept());
  const email = "preview-" + label + "-" + Date.now() + "@example.com";

  await page.goto(origin + "/ui/#register");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", {name:"Create account"}).click();
  await page.getByRole("heading", {name:"Welcome back"}).waitFor();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", {name:"Sign in"}).click();
  await page.getByRole("heading", {name:"Nutrition overview"}).waitFor();

  await nav.getByRole("link", {name:"Profile & goals"}).click();
  await page.getByLabel("Display name").fill("Demo account");
  await page.getByLabel("Age", {exact:true}).fill("30");
  await page.getByLabel("Height (cm)").fill("170");
  await page.getByLabel("Weight (kg)").fill("65");
  await page.getByLabel("Daily calories (kcal)").fill("2000");
  await page.getByLabel("Daily protein (g)").fill("100");
  await page.getByLabel("Daily carbohydrates (g)").fill("230");
  await page.getByLabel("Daily fat (g)").fill("70");
  await page.getByRole("button", {name:"Save settings"}).click();
  await page.getByText("Settings saved.").waitFor();

  await nav.getByRole("link", {name:"Food diary", exact:true}).click();
  await page.getByRole("button", {name:"Add food", exact:true}).click();
  await page.getByLabel("Food name").fill("Lentil bowl");
  await page.getByLabel("Serving").fill("1 bowl");
  await page.getByLabel("Calories (kcal)", {exact:true}).fill("400");
  await page.getByLabel("Protein (g)", {exact:true}).fill("22");
  await page.getByLabel("Carbohydrates (g)", {exact:true}).fill("60");
  await page.getByLabel("Fat (g)", {exact:true}).fill("8");
  await page.getByRole("button", {name:"Save food"}).click();
  await page.getByText("Food saved.").waitFor();
  await page.getByRole("button", {name:"Edit Lentil bowl"}).click();
  await page.getByLabel("Calories (kcal)", {exact:true}).fill("425");
  await page.getByRole("button", {name:"Save food"}).click();
  await page.getByText("1 bowl · 425 kcal", {exact:false}).waitFor();
  await page.getByRole("button", {name:"Add sample foods"}).click();
  await page.getByText("Sample foods added.").waitFor();

  await nav.getByRole("link", {name:"Overview", exact:true}).click();
  await page.getByRole("heading", {name:"1,435 kcal"}).waitFor();
  await page.getByLabel("Metric").selectOption("protein");
  await page.getByLabel("Metric").selectOption("calories");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label + " overflowed horizontally");
  if (process.env.SCREENSHOT_DIR) {
    await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR, label + ".png"), fullPage:true});
  }

  await nav.getByRole("link", {name:"Meal planner", exact:true}).click();
  await page.getByLabel("Budget with currency").fill("INR 500 per day");
  await page.getByRole("checkbox", {name:/Send these nutrition preferences/}).check();
  await page.getByRole("button", {name:"Generate meal plan"}).click();
  await page.getByText(/Gemini is not configured/).waitFor();
  await nav.getByRole("link", {name:"Shopping list", exact:true}).click();
  await page.getByText("Generate a meal plan to create your shopping list.").waitFor();

  await nav.getByRole("link", {name:"Food diary", exact:true}).click();
  await page.getByRole("button", {name:"Delete Lentil bowl"}).click();
  await page.getByText("Food deleted.").waitFor();
  assert.equal(await page.getByText("Lentil bowl", {exact:true}).count(), 0);
  await page.getByRole("button", {name:"Sign out"}).click();
  await page.getByRole("heading", {name:"Welcome back"}).waitFor();
  await page.reload();
  await page.getByRole("heading", {name:"Welcome back"}).waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("meal-planner-token")), null);
  assert.deepEqual(exceptions, []);
  await context.close();
  console.log(label + " passed at " + viewport.width + " x " + viewport.height);
  return email;
}

async function verifySavedPlan(browser, email) {
  const page = await browser.newPage();
  await page.goto(origin + "/ui/#login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("qa-only-passphrase-12345");
  await page.getByRole("button", {name:"Sign in"}).click();
  const nav = page.getByRole("navigation", {name:"Main navigation"});
  await nav.getByRole("link", {name:"Meal planner", exact:true}).click();
  await page.getByRole("heading", {name:"Latest meal plan"}).waitFor();
  assert.equal(await page.getByRole("heading", {name:"QA lentils"}).count(), 2);
  await page.getByText(/Nutrition values are AI estimates/).waitFor();
  await nav.getByRole("link", {name:"Shopping list", exact:true}).click();
  const item = page.getByRole("checkbox", {name:"Lentils 400 g"});
  await item.waitFor();
  assert.equal(await item.isChecked(), true);
  const update = page.waitForResponse(response =>
    response.url().includes("/shopping/") && response.request().method() === "PUT");
  await item.uncheck();
  assert.equal((await update).status(), 200);
  await page.reload();
  await item.waitFor();
  assert.equal(await item.isChecked(), false);
  await page.close();
  console.log("Stored plan and shopping list passed using mocked Gemini output.");
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_EXE,
    args:["--no-first-run"],
  });
  try {
    await Promise.all([
      run(browser,{width:1365,height:900},"desktop"),
      run(browser,{width:390,height:844},"mobile"),
    ]);
    if (process.env.QA_BROWSER_FIXTURE) await verifySavedPlan(browser, process.env.QA_BROWSER_FIXTURE);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });
