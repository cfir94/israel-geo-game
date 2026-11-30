/* נושאים במבחן: כיסוי השלבים, שאלות מיקום וקישור להמשך הלימוד. */
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function check() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.GAME_URL || pathToFileURL(resolve(__dirname, '../index.html')).href);
    const guest = page.locator('#acc-guest');
    const welcome = await guest.waitFor({ state: 'visible', timeout: 2500 }).then(() => true, () => false);
    if (welcome) {
      await guest.click();
      await page.locator('#account').waitFor({ state: 'hidden' });
    }
    await page.locator('#modes-grid button').filter({ hasText: 'נושאים במבחן' }).click();

    assert.equal(await page.locator('#levels-grid .topic').count(), 9);
    const stages = await page.evaluate(() => EXAM_TOPICS.map((topic, index) => ({
      id: topic.id,
      questions: buildQuestions('topics', index + 1).map(q => ({
        kind: q.kind,
        site: q.text,
        valid: Number.isFinite(q.target?.lat) && Number.isFinite(q.target?.lon) && q.showMap,
      })),
    })));
    assert.deepEqual(stages.map(stage => stage.id), [
      'religions', 'geology', 'water', 'ecology', 'new-settlement',
      'ancient', 'bible-archaeology', 'desert', 'jewish-settlement',
    ]);
    for (const { id, questions } of stages) {
      assert.ok(questions.length > 0 && questions.length <= 10, id);
      assert.equal(questions.length, new Set(questions.map(q => q.site)).size, id);
      assert.ok(questions.every(q => q.kind === 'mapPoint' && q.valid), id);
    }

    await page.locator('#levels-grid .topic').filter({ hasText: 'מים' }).click();
    const questionCount = stages.find(stage => stage.id === 'water').questions.length;
    for (let i = 0; i < questionCount; i++) {
      await page.evaluate(() => placePin(G.qs[G.idx].target));
      await page.getByRole('button', { name: 'אישור מיקום' }).click();
      await page.evaluate(() => nextQuestion());
    }

    const topicLink = page.locator('#res-review .topic-link');
    await topicLink.waitFor({ state: 'visible' });
    assert.equal(await topicLink.getAttribute('href'), 'https://moreyderech.com/guide-reports/topics/water/');
    assert.equal(await page.locator('#res-correct').textContent(), questionCount + '/' + questionCount);
    assert.deepEqual(errors, []);
    console.log('Nine exam stages, location-only questions, and water stage completion passed.');
  } finally {
    await browser.close();
  }
}

check().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
