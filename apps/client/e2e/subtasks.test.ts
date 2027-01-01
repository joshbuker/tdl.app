import type { Page } from '@playwright/test';
import { expect, openNewTaskOnServer, taskDialog, test } from './fixtures.ts';

// Subtasks beyond the spec's scenarios: target sizes (WCAG 2.2 2.5.8).

async function addOne(page: Page, title: string): Promise<void> {
  const region = taskDialog(page).getByRole('region', { name: 'Subtasks' });
  await region.getByRole('button', { name: 'Add subtask' }).click();
  const line = region.getByRole('textbox', { name: 'New subtask' });
  await line.fill(title);
  await line.press('Enter');
  await expect(region.getByRole('checkbox', { name: title })).toBeVisible();
  await line.press('Escape');
}

for (const [name, size] of [
  ['desktop', { width: 1280, height: 800 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`a subtask's checkbox is at least 24 px and clear of the drag handle (${name})`, async ({
    page,
    signUpByRequest,
  }) => {
    await page.setViewportSize(size);
    await signUpByRequest(page, `subtasks-target-${name}`);
    await openNewTaskOnServer(page, 'Pack for trip');
    await addOne(page, 'Toothbrush');
    const region = taskDialog(page).getByRole('region', { name: 'Subtasks' });
    const box = await region.getByRole('checkbox', { name: 'Toothbrush' }).boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(24);
    const handle = region.locator('[data-drag-handle]');
    if (name === 'phone') {
      await expect(handle).toHaveCount(0);
      return;
    }
    const handleBox = await handle.boundingBox();
    expect(handleBox).not.toBeNull();
    if (handleBox === null) return;
    // Side by side, not overlapping.
    expect(handleBox.x + handleBox.width).toBeLessThanOrEqual(box.x);
  });
}
