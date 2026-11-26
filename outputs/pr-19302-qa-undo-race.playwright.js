async (page) => {
  const cy = (name) => page.locator(`[data-cy="${name}"]`);
  const save = () => page.waitForResponse((response) =>
    response.url().includes('/global_settings') && response.request().method() === 'PUT'
  );
  // The retained QA app has raceOriginal=123 from the first reproduction.
  await page.goto('http://localhost:8093/pr-19302-qa/apps/907d0ecc-5133-418b-84fa-ea77c5da7da4/home');
  await cy('left-sidebar-variables-button').click();
  await cy('variables-row-app-raceOriginal').click();
  await cy('variable-name-input').fill('raceRenamed');
  const renamed = save();
  await cy('variable-name-input').press('Enter');
  await renamed;
  await page.waitForTimeout(150);
  let delayed = false;
  const handler = async (route) => {
    if (route.request().method() === 'PUT' && !delayed) {
      delayed = true;
      await new Promise((resolve) => setTimeout(resolve, 1800));
    }
    await route.continue(); // Real backend request, no fabricated response.
  };
  await page.route('**/global_settings', handler);
  try {
    await cy('dependency-detail-menu-button').click();
    await cy('dependency-detail-menu-delete-variable').click();
    await page.keyboard.press('Meta+z');
    await page.waitForTimeout(250);
    const pendingUndo = {
      original: await cy('variables-row-app-raceOriginal').count(),
      renamed: await cy('variables-row-app-raceRenamed').count(),
    };
    await page.waitForTimeout(2100);
    await page.keyboard.press('Meta+Shift+z');
    await page.waitForTimeout(500);
    const afterRedo = {
      original: await cy('variables-row-app-raceOriginal').count(),
      renamed: await cy('variables-row-app-raceRenamed').count(),
    };
    return { delayed, pendingUndo, afterRedo,
      expectedUndo: { original: 0, renamed: 1 },
      defectReproduced: pendingUndo.original === 1 && pendingUndo.renamed === 0,
    };
  } finally {
    await page.unroute('**/global_settings', handler);
  }
}
