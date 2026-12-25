import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const h = {};
globalThis.__saveUiHarness = h;
const bundle = await import(pathToFileURL(process.env.SAVE_UI_TEST_BUNDLE));
const renderSlots = component => () => {
  const page = component();
  h.cursor = 0;
  return page.type(page.props);
};
const ui = { ...bundle, Save: renderSlots(bundle.Save), Load: renderSlots(bundle.Load) };
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
function find(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return;
  }
  if (!node || typeof node !== "object") return;
  if (predicate(node)) return node;
  return find(node.props?.children, predicate);
}
const byKey = (tree, key) => find(tree, (node) => node.key === key);
const control = (tree, style) =>
  find(
    tree,
    (node) =>
      typeof node.props?.className === "string" &&
      node.props.className.split(" ").includes(style)
  );
const savePreview = () => ({
  index: 1,
  saveTime: "now",
  previewImage: "",
  nowStageState: { showName: "Mio", showText: "hello" },
});
beforeEach(() => {
  h.state = {
    userData: { optionData: { slPage: 1 }, globalGameVar: {} },
    saveData: { saveData: [] },
    GUI: { showTextBox: true, controlsVisibility: true },
  };
  h.stage = { enableFilm: "" };
  h.effects = [];
  h.stateValues = [{ page: 1, failed: false }];
  h.events = [];
  h.persist = 0;
  h.errors = [];
  h.calls = [];
  h.dispatch = (action) => h.events.push(action);
  h.read = async () => {};
  h.sounds = {
    playSePageChange: () => h.events.push("page"),
    playSeClick: () => h.events.push("click"),
    playSeEnter() {},
    playSeDialogOpen: () => h.events.push("dialog"),
  };
  h.save = async (i) => {
    h.calls.push(["save", i]);
    return true;
  };
  h.load = async (i) => {
    h.calls.push(["load", i]);
    return true;
  };
  h.dialog = undefined;
});
test("a slow or failed read never offers unverified slots for writing", async () => {
  h.stateValues = [];
  const wait = deferred();
  h.read = () => wait.promise;
  const pending = byKey(ui.Save(), "saveElement_1");
  h.effects[0]();
  assert.equal(pending.props.disabled, true);
  await pending.props.onClick();
  assert.deepEqual(h.calls, []);
  wait.resolve();
  await Promise.resolve();
  assert.equal(byKey(ui.Save(), "saveElement_1").props.disabled, false);
  h.stateValues = [{ page: 1, failed: true }];
  assert.equal(byKey(ui.Save(), "saveElement_1"), undefined);
  const retry = find(ui.Save(), n => n.props?.children === "slots.retry");
  retry.props.onClick();
  assert.equal(byKey(ui.Save(), "saveElement_1").props.disabled, true);
});
test("an invalid stored page cannot expose quick save or out-of-range slots", () => {
  for (const value of [0, -1, 1.5, 21, NaN, "2", null]) {
    h.state.userData.optionData.slPage = value;
    const menu = ui.Save();
    assert.equal(byKey(menu, "saveElement_1").props.disabled, false);
    assert.equal(byKey(menu, "saveElement_0"), undefined);
    assert.equal(byKey(menu, "saveElement_201"), undefined);
  }
});
test("reviewed empty and occupied slots pass their original value to the writer", async () => {
  const seen = [];
  h.save = async (...args) => { seen.push(args); return true; };
  await byKey(ui.Save(), "saveElement_1").props.onClick();
  const previous = savePreview();
  h.state.saveData.saveData[1] = previous;
  await byKey(ui.Save(), "saveElement_1").props.onClick();
  assert.equal(h.dialog.title, "覆盖存档 1？");
  assert.equal(h.dialog.leftText, "saving.overwrite");
  assert.equal(h.dialog.rightText, "saving.cancel");
  h.state.saveData.saveData[1] = { ...previous, saveTime: "changed" };
  await h.dialog.leftFunc();
  assert.deepEqual(seen, [[1, null], [1, previous]]);
});
test("a missing load slot is disabled and previews cannot load a remote image", async () => {
  const empty = byKey(ui.Load(), "loadElement_1");
  assert.equal(empty.props.disabled, true);
  await empty.props.onClick();
  assert.deepEqual(h.calls, []);
  const preview = h.state.saveData.saveData[1] = savePreview();
  preview.previewImage = "https://invalid.example/preview";
  assert.equal(find(ui.Load(), n => n.type === "img"), undefined);
  assert.equal(ui.canPreviewSave(preview), false);
  h.state.saveData.saveData[0] = preview;
  assert.equal(find(ui.BottomControlPanel(), n => n.type === "img" && n.props.src === preview.previewImage), undefined);
  assert.equal(ui.canPreviewSave({ ...preview, previewImage: "data:image/svg+xml;base64,AA==" }), false);
  preview.previewImage = "data:image/png;base64,AQ==";
  assert.equal(find(ui.Load(), n => n.type === "img").props.src, preview.previewImage);
});
test("empty slot save feedback waits for successful persistence", async () => {
  const wait = deferred();
  h.save = () => wait.promise;
  const click = byKey(ui.Save(), "saveElement_1").props.onClick();
  assert.deepEqual(h.events, []);
  wait.resolve(true);
  await click;
  assert.deepEqual(h.events, ["page"]);
});
test("failed empty slot save gives no success feedback", async () => {
  h.save = async () => false;
  await byKey(ui.Save(), "saveElement_1").props.onClick();
  assert.deepEqual(h.events, []);
  assert.equal(h.persist, 0);
});
test("overwrite confirmation only persists settings and plays success feedback after successful save", async () => {
  h.state.saveData.saveData[1] = savePreview();
  await byKey(ui.Save(), "saveElement_1").props.onClick();
  assert.deepEqual(h.calls, []);
  h.save = async () => false;
  await h.dialog.leftFunc();
  assert.deepEqual(h.events, ["dialog"]);
  assert.equal(h.persist, 0);
  h.save = async () => true;
  await h.dialog.leftFunc();
  assert.deepEqual(h.events, ["dialog", "page"]);
  assert.equal(h.persist, 1);
});
test("load feedback waits for completed native restore", async () => {
  h.state.saveData.saveData[1] = savePreview();
  const wait = deferred();
  h.load = () => wait.promise;
  const click = byKey(ui.Load(), "loadElement_1").props.onClick();
  assert.deepEqual(h.events, []);
  wait.resolve(true);
  await click;
  assert.deepEqual(h.events, ["click"]);
});
test("failed load leaves menu feedback and visibility unchanged", async () => {
  h.state.saveData.saveData[1] = savePreview();
  h.load = async () => false;
  await byKey(ui.Load(), "loadElement_1").props.onClick();
  assert.deepEqual(h.events, []);
});
for (const [className, method] of [
  ["fastsave", "save"],
  ["fastload", "load"],
]) {
  test(`${className} feedback follows successful completion`, async () => {
    const wait = deferred();
    h[method] = () => wait.promise;
    const click = control(ui.BottomControlPanel(), className).props.onClick();
    assert.deepEqual(h.events, []);
    wait.resolve(true);
    await click;
    assert.deepEqual(h.events, ["click"]);
  });
  test(`${className} failure gives no success feedback`, async () => {
    h[method] = async () => false;
    await control(ui.BottomControlPanel(), className).props.onClick();
    assert.deepEqual(h.events, []);
  });
}
test("malformed stored previews do not crash any save/load surface", () => {
  h.state.saveData.saveData[0] = { nowStageState: null };
  h.state.saveData.saveData[1] = {
    nowStageState: { showName: { bad: true }, showText: [] },
  };
  assert.doesNotThrow(() => ui.Save());
  assert.doesNotThrow(() => ui.Load());
  assert.doesNotThrow(() => ui.BottomControlPanel());
  assert.equal(ui.canPreviewSave(h.state.saveData.saveData[0]), false);
  assert.equal(ui.canPreviewSave(savePreview()), true);
});
for (const name of ["Save", "Load"])
  test(`${name} slot read rejection is reported without unhandled rejection`, async () => {
    h.read = async () => {
      throw Error("storage read failed");
    };
    ui[name]();
    h.effects[0]();
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(h.errors[0], /storage read failed/);
  });
