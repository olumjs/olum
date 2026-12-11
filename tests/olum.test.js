const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

let passed = 0;
let failed = 0;

const COLOR = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = (s) => paint("32", s);
const red = (s) => paint("31", s);
const dim = (s) => paint("2", s);
const bold = (s) => paint("1", s);
const yellow = (s) => paint("33", s);
const cyan = (s) => paint("36", s);
const PASS_ICON = green("✔");
const FAIL_ICON = red("✖");

const OLUM_SRC = fs.readFileSync(
  path.join(__dirname, "../core/olum.js"),
  "utf8",
);
const VDOM_SRC = fs.readFileSync(
  path.join(__dirname, "../core/vdom.js"),
  "utf8",
);
const STORE_SRC = fs.readFileSync(
  path.join(__dirname, "../core/store.js"),
  "utf8",
);
const TRANSITION_SRC = fs.readFileSync(
  path.join(__dirname, "../core/transition.js"),
  "utf8",
);
function load(opts) {
  const dev = !opts || opts.dev !== false;
  const dom = new JSDOM(
    "<!doctype html><html><head></head><body></body></html>",
    { url: "http://localhost/" },
  );

  global.__OLUM_DEV__ = dev;
  global.window = dom.window;
  global.document = dom.window.document;
  global.CustomEvent = dom.window.CustomEvent;
  global.Node = dom.window.Node;

  let src = STORE_SRC.replace(/^\s*export\s+default\s+/m, "");
  src +=
    "\n" +
    TRANSITION_SRC.replace(/^\s*export\s+default\s+transition;\s*$/m, "");
  src +=
    "\n" +
    VDOM_SRC.replace(/^\s*import .*$/gm, "").replace(
      /^\s*export\s+default\s+vdom;\s*$/m,
      "",
    );
  src +=
    "\n" +
    OLUM_SRC.replace(/^\s*import .*$/gm, "")
      .replace(/^.*await import\(.*$/gm, "")
      .replace(/^\s*export\s+default\s+/m, "const __OlumClass = ")
      .replace(/^\s*export\s+const\s+/gm, "const ");
  src += "\n__olumRT.store = createStore(__olumRT);";
  src += "\n__olumRT.useTransition(transition);";

  src +=
    "\n;return { Olum: __OlumClass, onMount: onMount, props: props, scope: scope, olumRT: __olumRT };";
  const exported = new Function(src)();

  return {
    window: dom.window,
    document: dom.window.document,
    olum: dom.window.olum,
    ...exported,
  };
}

let currentSection = "(no section)";
const failedSections = [];

function recordFail(name) {
  failed++;
  failedSections.push({ section: currentSection, name });
}

function check(name, fn) {
  let ok = false;
  let detail = "";
  try {
    ok = fn();
  } catch (e) {
    detail = " (" + e.message + ")";
  }
  if (ok) {
    passed++;
    console.log("  " + PASS_ICON + " " + name);
  } else {
    recordFail(name);
    console.log("  " + FAIL_ICON + " " + red(name) + dim(detail));
    console.log("      " + dim("↳ in " + currentSection));
  }
}

function section(title) {
  currentSection = title;
  console.log("\n" + bold(cyan(title)));
}

console.log(
  "\n" + bold("🧪 OlumJS runtime fixtures") + "\n========================",
);

section("§0 module bootstrap");

check("evaluating the module installs window.olum in development", () => {
  const { window } = load();
  return (
    window.olum &&
    typeof window.olum.esc === "function" &&
    typeof window.olum.buildTree === "function"
  );
});

check(
  "production (no __OLUM_DEV__) exposes only version + framework on window.olum",
  () => {
    const { window, olumRT } = load({ dev: false });
    const g = window.olum;
    return (
      Object.keys(g).sort().join(",") === "framework,version" &&
      g.framework === "OlumJS" &&
      g.version === olumRT.version &&
      Object.isFrozen(g) &&
      typeof olumRT.buildTree === "function"
    );
  },
);

check("the runtime rides on the default export, not on window", () => {
  const { Olum, olumRT } = load({ dev: false });
  return Olum.__olum === olumRT && typeof Olum.__olum.mkElm === "function";
});

check("the default export is the Olum class", () => {
  const { Olum } = load();
  return typeof Olum === "function" && typeof new Olum().use === "function";
});

section("§1 esc() escape-by-default");

check("escapes <, >, & into entities", () => {
  const { olum } = load();
  return olum.esc("<b> & </b>") === "&lt;b&gt; &amp; &lt;/b&gt;";
});

check("escapes double and single quotes", () => {
  const { olum } = load();
  return olum.esc(`"a" 'b'`) === "&quot;a&quot; &#39;b&#39;";
});

check("null and undefined render as empty string", () => {
  const { olum } = load();
  return olum.esc(null) === "" && olum.esc(undefined) === "";
});

check("numbers and plain strings pass through (stringified)", () => {
  const { olum } = load();
  return olum.esc(42) === "42" && olum.esc("hi") === "hi";
});

check("ampersand is escaped first (no double-escaping)", () => {
  const { olum } = load();

  return olum.esc("&lt;") === "&amp;lt;";
});

check("olum.html() marker is passed through unescaped", () => {
  const { olum } = load();
  return olum.esc(olum.html("<i>raw</i>")) === "<i>raw</i>";
});

section("§2 html() raw opt-in");

check("returns an __olumHtml marker object", () => {
  const { olum } = load();
  const m = olum.html("<b>x</b>");
  return m.__olumHtml === true && m.html === "<b>x</b>";
});

check("null/undefined value becomes empty string", () => {
  const { olum } = load();
  return olum.html(null).html === "" && olum.html(undefined).html === "";
});

section("§3 clean()");

check('the literal string "null" becomes null', () => {
  const { olum } = load();
  return olum.clean("null") === null;
});

check("trims surrounding whitespace", () => {
  const { olum } = load();
  return olum.clean("  hi  ") === "hi";
});

section("§4 type guards");

check("isObj: objects/arrays true, null/primitives false", () => {
  const { olum } = load();
  return (
    olum.isObj({}) &&
    olum.isObj([]) &&
    !olum.isObj(null) &&
    !olum.isObj("s") &&
    !olum.isObj(3)
  );
});

check("isFullArr: non-empty array only", () => {
  const { olum } = load();
  return (
    olum.isFullArr([1]) && !olum.isFullArr([]) && !olum.isFullArr({ a: 1 })
  );
});

check("isFullObj: object with keys only", () => {
  const { olum } = load();
  return olum.isFullObj({ a: 1 }) && !olum.isFullObj({});
});

section("§5 mkElm()");

check("creates an element of the requested tag", () => {
  const { olum } = load();
  return olum.mkElm("section").tagName === "SECTION";
});

check("stamps data-olum JSON when name+id given", () => {
  const { olum } = load();
  const el = olum.mkElm("div", "Card", "42");
  return JSON.parse(el.getAttribute("data-olum")).compName === "Card";
});

check("omits data-olum when name/id are missing", () => {
  const { olum } = load();
  return olum.mkElm("div").getAttribute("data-olum") === null;
});

section("§6 injectStyle()");

check("injects a <style> tag with the css into <head>", () => {
  const { olum, document } = load();
  olum.injectStyle("Card", ".x{color:red}");
  const tag = document.getElementById("olum-style-Card");
  return !!tag && tag.textContent === ".x{color:red}";
});

check("is idempotent — same component injects once", () => {
  const { olum, document } = load();
  olum.injectStyle("Card", ".x{color:red}");
  olum.injectStyle("Card", ".x{color:blue}");
  return document.querySelectorAll("#olum-style-Card").length === 1;
});

check("empty / whitespace css injects nothing", () => {
  const { olum, document } = load();
  olum.injectStyle("Empty", "   ");
  return document.getElementById("olum-style-Empty") === null;
});

section("§7 proxyHandler() reactivity");

function reactiveState(extra) {
  const { olum, window } = load();
  const state = Object.assign(
    { count: 0, __olum__: { compName: "App", compId: "1" } },
    extra,
  );
  return { olum, window, state };
}

check("get returns the underlying value", () => {
  const { olum, state } = reactiveState();
  const p = olum.proxyHandler(state, null, null);
  return p.count === 0;
});

check("set emits an updateOlumComp event", () => {
  const { olum, window, state } = reactiveState();
  const p = olum.proxyHandler(state, null, null);
  let fired = null;
  window.addEventListener("updateOlumComp", (e) => (fired = e.detail));
  p.count = 5;
  return p.count === 5 && fired && fired.compName === "App";
});

check("setting the same value does not emit", () => {
  const { olum, window, state } = reactiveState();
  const p = olum.proxyHandler(state, null, null);
  let fired = 0;
  window.addEventListener("updateOlumComp", () => fired++);
  p.count = 0;
  return fired === 0;
});

check("the __olum__ tag is write-protected", () => {
  const { olum, state } = reactiveState();
  const p = olum.proxyHandler(state, null, null);
  let threw = false;
  try {
    p.__olum__ = "hacked";
  } catch (e) {
    threw = true;
  }
  return threw || p.__olum__.compName === "App";
});

check("a matching watcher is called with (oldVal, newVal)", () => {
  const { olum, state } = reactiveState();
  let seen = null;
  const watcher = { count: (o, n) => (seen = [o, n]) };
  const p = olum.proxyHandler(state, watcher, null);
  p.count = 7;
  return seen && seen[0] === 0 && seen[1] === 7;
});

check("deleteProperty emits an update too", () => {
  const { olum, window, state } = reactiveState({ tmp: 1 });
  const p = olum.proxyHandler(state, null, null);
  let fired = false;
  window.addEventListener("updateOlumComp", () => (fired = true));
  delete p.tmp;
  return fired && !("tmp" in state);
});

check("nested object set emits", () => {
  const { olum, window, state } = reactiveState({ user: { name: "a" } });
  const p = olum.proxyHandler(state, null, null);
  let fired = null;
  window.addEventListener("updateOlumComp", (e) => (fired = e.detail));
  p.user.name = "b";
  return fired && fired.compName === "App" && state.user.name === "b";
});

check("array push emits", () => {
  const { olum, window, state } = reactiveState({ items: ["x"] });
  const p = olum.proxyHandler(state, null, null);
  let fired = 0;
  window.addEventListener("updateOlumComp", () => fired++);
  p.items.push("y");
  return fired > 0 && state.items.length === 2;
});

check("Set.add and Map.set emit; size/get work through the proxy", () => {
  const { olum, window, state } = reactiveState({
    tags: new Set(["a"]),
    meta: new Map([["k", { n: 1 }]]),
  });
  const p = olum.proxyHandler(state, null, null);
  let fired = 0;
  window.addEventListener("updateOlumComp", () => fired++);
  p.tags.add("b");
  p.meta.set("k2", 2);
  p.meta.get("k").n = 5;
  return fired === 3 && p.tags.size === 2 && state.meta.get("k").n === 5;
});

check("nested proxies have stable identity", () => {
  const { olum, state } = reactiveState({ user: { name: "a" } });
  const p = olum.proxyHandler(state, null, null);
  return p.user === p.user;
});

check("non-plain objects (Date) pass through raw", () => {
  const { olum, state } = reactiveState({ when: new Date() });
  const p = olum.proxyHandler(state, null, null);
  return typeof p.when.getTime() === "number" && p.when === state.when;
});

check("assigning a wrapped value back stores the raw object", () => {
  const { olum, state } = reactiveState({ user: { name: "a" } });
  const p = olum.proxyHandler(state, null, null);
  p.copy = p.user;
  return state.copy === state.user;
});

section("§8 proxyHandlerForScope()");

check("writes mirror into the original proxy", () => {
  const { olum } = load();
  const original = {};
  const mirror = olum.proxyHandlerForScope({}, original);
  mirror.a = 9;
  return original.a === 9 && mirror.a === 9;
});

section("§9 $emit()");

check("$emit dispatches a CustomEvent carrying the payload", () => {
  const { olum, window } = load();
  let detail = null;
  window.addEventListener("ping", (e) => (detail = e.detail));
  olum.$emit("ping", { n: 1 });
  return detail && detail.n === 1;
});

section("§10 props() accessor");

function withStore(store) {
  const env = load();
  env.window.olum.app.store = store;
  return env;
}

check("reads a prop from the instance's incomingProps", () => {
  const { props } = withStore({ child: { incomingProps: { v: 11 } } });
  return props("child").v === 11;
});

check("exposes slot content as props().children", () => {
  const { props } = withStore({
    child: { incomingProps: {}, children: "<p>hi</p>" },
  });
  return props("child").children === "<p>hi</p>";
});

check("a missing store entry yields undefined props", () => {
  const { props } = withStore({});
  return props("ghost").v === undefined;
});

check("assigning a prop warns and is ignored", () => {
  const { props } = withStore({
    child: { parentCompName: "parent", incomingProps: { v: 1 } },
    parent: { stateProps: { count: 0 } },
  });
  let warned = false;
  const origWarn = console.warn;
  console.warn = (msg) => {
    if (String(msg).includes("read-only")) warned = true;
  };
  props("child").v = 99;
  console.warn = origWarn;
  return warned && props("child").v === 1;
});

check("assigning a prop leaves the parent's state untouched", () => {
  const { props } = withStore({
    child: { parentCompName: "parent", incomingProps: { v: 1 } },
    parent: { stateProps: { count: 0 } },
  });
  const origWarn = console.warn;
  console.warn = () => {};
  props("child").v = 99;
  console.warn = origWarn;
  return global.window.olum.app.store.parent.stateProps.count === 0;
});

section("§11 directOlums()");

check("returns only top-level <olum> placeholders (skips nested)", () => {
  const { olum, document } = load();
  const container = document.createElement("div");
  container.innerHTML = `<olum name="A"><olum name="B"></olum></olum><olum name="C"></olum>`;
  const names = olum.directOlums(container).map((p) => p.getAttribute("name"));
  return (
    names.length === 2 &&
    names.includes("A") &&
    names.includes("C") &&
    !names.includes("B")
  );
});

section("§12 buildTree()");

function makeComp(html, components) {
  const el = global.document.createElement("div");
  el.innerHTML = html;
  return {
    __OLUM__: { compName: "App", getElm: el, components: components || {} },
    methodsRef: {},
    hooks: {},
  };
}

check("a childless component returns its root element unchanged", () => {
  const { window } = load();
  const comp = makeComp(`<span>hi</span>`);
  window.olum.app.store = { App: comp };
  window.olum.app.registry = {};
  const tree = window.olum.buildTree(comp, window.olum.app.store, "App");
  return tree && tree.querySelector("span").textContent === "hi";
});

check("an <olum> placeholder is replaced by the child's element", () => {
  const { window, document } = load();
  const childElm = document.createElement("p");
  childElm.textContent = "child";
  const childFactory = (instanceKey) => ({
    __OLUM__: { compName: "Child", getElm: childElm, components: {} },
    methodsRef: {},
    hooks: {},
  });
  const comp = makeComp(`<olum name="Child"></olum>`, { Child: childFactory });
  window.olum.app.store = { App: comp };
  window.olum.app.registry = {};
  const tree = window.olum.buildTree(comp, window.olum.app.store, "App");

  return (
    !tree.querySelector("olum") &&
    tree.querySelector("p") &&
    tree.querySelector("p").textContent === "child"
  );
});

function slotOwnerTree(withOwner) {
  const { window, document } = load();
  const store = {};
  const pick = () => "picked";

  const cardElm = document.createElement("b");
  const cardFactory = () => ({
    __OLUM__: { compName: "Card", getElm: cardElm, components: {} },
    methodsRef: {},
    hooks: {},
  });

  const sectionElm = document.createElement("section");
  sectionElm.innerHTML =
    `<olum name="Card" data-o-props-src="onPick:method:pick"` +
    (withOwner ? ` data-o-props-owner="App"` : ``) +
    `></olum>`;
  const sectionFactory = () => ({
    __OLUM__: {
      compName: "Section",
      getElm: sectionElm,
      components: { Card: cardFactory },
    },
    methodsRef: {},
    hooks: {},
  });

  const app = makeComp(`<olum name="Section"></olum>`, {
    Section: sectionFactory,
  });
  app.methodsRef = { pick };
  store.App = app;
  window.olum.app.store = store;
  window.olum.app.registry = {};
  window.olum.buildTree(app, store, "App");
  return { store, pick };
}

check(
  "a function prop authored in another component's slot resolves against the AUTHOR",
  () => {
    const { store, pick } = slotOwnerTree(true);
    const card = store["App>Section#0>Card#0"];
    return !!card && card.incomingProps.onPick === pick;
  },
);

check(
  "without data-o-props-owner the prop resolves against the container (nothing to find)",
  () => {
    const { store } = slotOwnerTree(false);
    const card = store["App>Section#0>Card#0"];

    return !!card && card.incomingProps.onPick === undefined;
  },
);

check("a missing child factory warns and leaves the placeholder", () => {
  const { window } = load();
  const comp = makeComp(`<olum name="Ghost"></olum>`);
  window.olum.app.store = { App: comp };
  window.olum.app.registry = {};
  let warned = false;
  const origWarn = console.warn;
  console.warn = () => (warned = true);
  try {
    window.olum.buildTree(comp, window.olum.app.store, "App");
  } finally {
    console.warn = origWarn;
  }
  return warned && comp.__OLUM__.getElm.querySelector("olum");
});

section("§13 eventsHandler()");

function wireEvent(tag, attr, methods, mode) {
  const { olum, window, document } = load();
  const el = document.createElement(tag);
  el.setAttribute("data-o-event", attr);
  if (mode) el.setAttribute("data-o-event-mode", mode);
  olum.eventsHandler(el, [el], "App", methods);
  return { el, window };
}

check("substitutes $event with the real event object", () => {
  let received;
  const { el, window } = wireEvent("input", 'oninput|setVal=["$event"]', {
    setVal: (e) => (received = e),
  });
  el.dispatchEvent(new window.Event("input"));
  return received && received.type === "input";
});

check("extra serialized args (loop variables) are passed after $event", () => {
  let received;
  const { el, window } = wireEvent(
    "input",
    'onchange|toggle=["$event","Mint choc chip"]',
    {
      toggle: (e, flavour) => (received = { type: e.type, flavour }),
    },
  );
  el.dispatchEvent(new window.Event("change"));
  return (
    received &&
    received.type === "change" &&
    received.flavour === "Mint choc chip"
  );
});

check("a no-arg handler still receives the event", () => {
  let received;
  const { el, window } = wireEvent("button", "onclick|inc=[]", {
    inc: (e) => (received = e),
  });
  el.dispatchEvent(new window.Event("click"));
  return received && received.type === "click";
});

check("multiple handlers in one attribute all fire", () => {
  const calls = [];
  const { el, window } = wireEvent("button", 'onclick|a=[]&b=["$event"]', {
    a: () => calls.push("a"),
    b: (e) => calls.push("b:" + e.type),
  });
  el.dispatchEvent(new window.Event("click"));
  return calls.join(",") === "a,b:click";
});

check("the `once` modifier fires the handler a single time", () => {
  let n = 0;
  const { el, window } = wireEvent(
    "button",
    "onclick|inc=[]",
    { inc: () => n++ },
    "once",
  );
  el.dispatchEvent(new window.Event("click"));
  el.dispatchEvent(new window.Event("click"));
  return n === 1;
});

check("the `prevent` modifier calls preventDefault", () => {
  const { el, window } = wireEvent(
    "button",
    "onclick|inc=[]",
    { inc: () => {} },
    "prevent",
  );
  const evt = new window.Event("click", { cancelable: true });
  el.dispatchEvent(evt);
  return evt.defaultPrevented === true;
});

check("the data-o-event attribute is stripped after wiring", () => {
  const { el } = wireEvent("button", "onclick|inc=[]", { inc: () => {} });
  return el.getAttribute("data-o-event") === null;
});

check("an unknown method warns instead of throwing", () => {
  const { el, window } = wireEvent("button", "onclick|missing=[]", {});
  let warned = false;
  const orig = console.warn;
  console.warn = () => (warned = true);
  try {
    el.dispatchEvent(new window.Event("click"));
  } finally {
    console.warn = orig;
  }
  return warned;
});

section("§14 stylesHandler()");

check("applies a data-o-style JSON object as inline styles", () => {
  const { olum, document } = load();
  const el = document.createElement("div");
  el.setAttribute(
    "data-o-style",
    JSON.stringify({ color: "red", padding: "8px" }),
  );
  olum.stylesHandler(el, [el], "App");
  const style = el.getAttribute("style") || "";
  return (
    /color:\s*red/.test(style) &&
    /padding:\s*8px/.test(style) &&
    el.getAttribute("data-o-style") === null
  );
});

check("a falsy style value is skipped", () => {
  const { olum, document } = load();
  const el = document.createElement("div");
  el.setAttribute("data-o-style", JSON.stringify({ color: "", margin: "1px" }));
  olum.stylesHandler(el, [el], "App");
  const style = el.getAttribute("style") || "";
  return !/color/.test(style) && /margin:\s*1px/.test(style);
});

section("§15 handleMarkup()");

check(
  "stamps data-child-of and the scope id on the element and descendants",
  () => {
    const { olum, document } = load();
    const el = document.createElement("div");
    el.innerHTML = `<span></span>`;
    olum.handleMarkup("App", "abc123", el, {});
    const span = el.querySelector("span");
    return (
      el.getAttribute("data-child-of") === "App" &&
      el.getAttribute("data-o-abc123") === "" &&
      span.getAttribute("data-child-of") === "App" &&
      span.getAttribute("data-o-abc123") === ""
    );
  },
);

check("handleMarkup also wires events on descendants", () => {
  const { olum, window, document } = load();
  const el = document.createElement("div");
  const btn = document.createElement("button");
  btn.setAttribute("data-o-event", "onclick|inc=[]");
  el.appendChild(btn);
  let fired = false;
  olum.handleMarkup("App", "abc123", el, { inc: () => (fired = true) });
  btn.dispatchEvent(new window.Event("click"));
  return fired && btn.getAttribute("data-o-event") === null;
});

section("§16 named exports");

check("onMount(cb) returns the callback as-is", () => {
  const { onMount } = load();
  const cb = () => 42;
  return onMount(cb) === cb;
});

check("props export delegates to window.olum.props", () => {
  const { props, window } = load();
  window.olum.app.store = { c: { incomingProps: { k: 1 } } };
  return props("c").k === 1;
});

section("§17 scope()");

function scopeEnv() {
  const env = load();
  const mk = (name) => {
    const el = env.document.createElement("div");
    el.setAttribute("data-name", name);
    return {
      el,
      stateProps: { who: name },
      props: { p: name },
      methods: { m: () => name },
    };
  };
  env.window.olum.app.store = {
    page: mk("page"),
    "page>Item#0": mk("first"),
    "page>Item#1": mk("second"),
    "page>Card@7": mk("keyed"),
  };
  return env;
}

check(
  "returns the mounted instance's surface: key, el, state, props, methods",
  () => {
    const env = scopeEnv();
    const s = env.scope("Item");
    const entry = env.window.olum.app.store["page>Item#0"];
    return (
      s.key === "page>Item#0" &&
      s.el === entry.el &&
      s.state === entry.stateProps &&
      s.props === entry.props &&
      s.methods === entry.methods
    );
  },
);

check("the index argument picks the Nth mounted instance", () => {
  const env = scopeEnv();
  return (
    env.scope("Item", 1).state.who === "second" &&
    env.scope("Item", 0).state.who === "first"
  );
});

check("a keyed instance (@key suffix) is matched by name too", () => {
  const env = scopeEnv();
  return env.scope("Card").key === "page>Card@7";
});

check("no match returns null and warns", () => {
  const env = scopeEnv();
  let warned = false;
  const origWarn = console.warn;
  console.warn = () => (warned = true);
  let result;
  try {
    result = env.scope("Ghost");
  } finally {
    console.warn = origWarn;
  }
  return result === null && warned;
});

section("§18 use() mount dispatch");

function mountable(document) {
  const el = document.createElement("div");
  el.innerHTML = `<span>hi</span>`;
  return () => ({
    __OLUM__: { compName: "App", getElm: el, components: {} },
    methodsRef: {},
    props: {},
    methods: {},
    hooks: {
      mounted: null,
      unMounted: null,
      isMounted: false,
      isUnMounted: false,
    },
  });
}

function mount(factory) {
  const { Olum, window, document } = load();
  document.body.innerHTML = `<div id="olum-app"></div>`;
  new Olum().$("#olum-app").use(factory);
  return window.document.querySelector("#olum-app").innerHTML;
}

check(
  "a named component factory mounts (bundled build: name is the module's local name)",
  () => {
    const { document } = load();
    const page = mountable(document);
    return mount(page).includes("hi");
  },
);

check(
  "an anonymous component factory mounts (bundled build: export inlined at the call site)",
  () => {
    const { document } = load();
    const factory = mountable(document);
    return mount((...args) => factory(...args)).includes("hi");
  },
);

check("a router instance still takes the router branch", () => {
  const { Olum, document } = load();
  document.body.innerHTML = `<div id="olum-app"></div>`;
  let listened = false;
  const router = {
    name: () => "Router",
    isReady: true,
    listen: () => (listened = true),
    pathname: () => "/",
  };
  router.__proto__ = Object.create(Object.prototype);
  new Olum().$("#olum-app").use(router);
  return listened && typeof router.render === "function";
});

check("a factory renamed by a minifier mounts", () => {
  const { document } = load();
  const factory = mountable(document);
  const n = factory;
  return mount(n).includes("hi");
});

check(
  "a non-callable, non-router argument fails in useComponent, not in use()",
  () => {
    const { Olum, document } = load();
    document.body.innerHTML = `<div id="olum-app"></div>`;
    try {
      new Olum().$("#olum-app").use({ nope: true });
      return false;
    } catch (err) {
      return err instanceof TypeError && /is not a function/.test(err.message);
    }
  },
);

check(
  "an already-invoked component (use(Page()) typo) fails loudly rather than silently",
  () => {
    const { Olum, document } = load();
    document.body.innerHTML = `<div id="olum-app"></div>`;
    const entry = mountable(document)();
    try {
      new Olum().$("#olum-app").use(entry);
      return false;
    } catch (err) {
      return /is not a function/.test(err.message);
    }
  },
);

check(
  "passing the Router class instead of an instance hits Router's own new-keyword guard",
  () => {
    const { Olum, document } = load();
    document.body.innerHTML = `<div id="olum-app"></div>`;
    function Router(config) {
      if (!(this instanceof Router))
        throw new Error("can't invoke 'Router' without 'new' keyword");
    }
    try {
      new Olum().$("#olum-app").use(Router);
      return false;
    } catch (err) {
      return /without 'new' keyword/.test(err.message);
    }
  },
);

section("§19 <head> page metadata merge");

const BASELINE_HEAD = `<title>Olum Project</title><meta charset="UTF-8" /><meta name="generator" content="OlumJS" /><link rel="stylesheet" href="/main.css" />`;

function withHead(head) {
  const env = load();
  env.document.head.innerHTML = head === undefined ? BASELINE_HEAD : head;
  return env;
}
const headHtml = (document) => document.head.innerHTML.replace(/\s+/g, " ");

const parked = (document) => {
  const box = document.head.querySelector("script[data-olum-parked]");
  return box ? JSON.parse(box.textContent).join("").replace(/\s+/g, " ") : "";
};

const liveHead = (document) => {
  const head = document.head.cloneNode(true);
  head.querySelectorAll("script[data-olum-parked]").forEach((n) => n.remove());
  return head.innerHTML.replace(/\s+/g, " ");
};

check(
  "a page <title> takes index.html's exact position, and the original is parked",
  () => {
    const { olum, document } = withHead();
    olum.applyHead(`<title>Match page</title>`);
    const live = document.head.children[0];
    return (
      live.tagName === "TITLE" &&
      live.textContent === "Match page" &&
      live.getAttribute("data-olum-head") === "0" &&
      /<title>Olum Project<\/title>/.test(parked(document))
    );
  },
);

check("a tag index.html does not have is appended", () => {
  const { olum, document } = withHead();
  olum.applyHead(`<meta property="og:title" content="Match" />`);
  return (
    /<meta property="og:title" content="Match" data-olum-head=""/.test(
      headHtml(document),
    ) && !parked(document)
  );
});

check(
  "navigating to a page with no head restores index.html's head exactly",
  () => {
    const { olum, document } = withHead();
    const before = headHtml(document);
    olum.applyHead(
      `<title>Match page</title><meta property="og:title" content="Match" />`,
    );
    olum.applyHead("");
    return headHtml(document) === before && !parked(document);
  },
);

check("page A's metadata cannot leak into page B", () => {
  const { olum, document } = withHead();
  olum.applyHead(
    `<meta property="og:title" content="A" /><meta name="robots" content="noindex" />`,
  );
  olum.applyHead(`<meta property="og:title" content="B" />`);
  const html = headHtml(document);
  return (
    /content="B"/.test(html) &&
    !/content="A"/.test(html) &&
    !/robots/.test(html)
  );
});

check("index.html's stylesheet survives a page that links its own", () => {
  const { olum, document } = withHead();
  olum.applyHead(`<link rel="stylesheet" href="/page.css" />`);
  const html = headHtml(document);
  return /href="\/main.css"/.test(html) && /href="\/page.css"/.test(html);
});

check("a repeated slot inside ONE head keeps the last tag, not both", () => {
  const { olum, document } = withHead();
  olum.applyHead(
    `<meta name="robots" content="noindex" /><meta name="robots" content="all" />`,
  );
  const html = headHtml(document);
  return /content="all"/.test(html) && !/content="noindex"/.test(html);
});

check("charset, canonical and ld+json each override their own slot", () => {
  const { olum, document } = withHead(
    BASELINE_HEAD +
      `<link rel="canonical" href="/old" /><script type="application/ld+json">{"a":1}</script>`,
  );
  olum.applyHead(
    `<meta charset="utf-8" /><link rel="canonical" href="/new" /><script type="application/ld+json">{"a":2}</script>`,
  );
  const html = liveHead(document);
  return (
    !/UTF-8/.test(html) &&
    /href="\/new"/.test(html) &&
    !/href="\/old"/.test(html) &&
    /\{"a":2\}/.test(html) &&
    !/\{"a":1\}/.test(html) &&
    /UTF-8/.test(parked(document)) &&
    /\/old/.test(parked(document))
  );
});

check("a <style> injected by injectStyle is never touched", () => {
  const { olum, document } = withHead();
  olum.injectStyle("Page", "main{color:red}");
  olum.applyHead(`<title>Match page</title>`);
  olum.applyHead("");
  return !!document.getElementById("olum-style-Page");
});

check(
  "a prerendered head round-trips: navigating away recovers index.html's head",
  () => {
    const first = withHead();
    first.olum.applyHead(
      `<title>Match page</title><meta property="og:title" content="A" />`,
    );
    const prerendered = first.document.head.innerHTML;

    const cold = withHead(prerendered);
    cold.olum.applyHead("");
    const after = headHtml(cold.document);

    const clean = withHead();
    clean.olum.applyHead("");
    return (
      after === headHtml(clean.document) && !/og:title|Match page/.test(after)
    );
  },
);

check(
  "a prerendered head holds one <title> and one description in its source",
  () => {
    const { olum, document } = withHead(
      BASELINE_HEAD + `<meta name="description" content="Shell" />`,
    );
    olum.applyHead(
      `<title>Match page</title><meta name="description" content="Page" />`,
    );
    const source = document.head.innerHTML;
    return (
      (source.match(/<title/g) || []).length === 1 &&
      (source.match(/<meta name="description"/g) || []).length === 1 &&
      !/<template/.test(source) &&
      /<script type="application\/json" data-olum-parked="">/.test(source)
    );
  },
);

check("parked markup can't close its own <script>", () => {
  const { olum, document } = withHead(
    BASELINE_HEAD + `<meta name="description" content="</script><b>x</b>" />`,
  );
  olum.applyHead(`<meta name="description" content="Page" />`);
  const box = document.head.querySelector("script[data-olum-parked]");
  return (
    !/<\//.test(box.textContent) &&
    JSON.parse(box.textContent)[0].indexOf("</script>") !== -1
  );
});

check(
  "a head prerendered with the old <template> parking still round-trips",
  () => {
    const legacy =
      `<title data-olum-head="0">Match page</title><meta charset="UTF-8" /><meta name="generator" content="OlumJS" />` +
      `<link rel="stylesheet" href="/main.css" /><meta property="og:title" content="A" data-olum-head="" />` +
      `<template data-olum-head=""><title>Olum Project</title></template>`;
    const cold = withHead(legacy);
    cold.olum.applyHead("");
    const after = headHtml(cold.document);
    const clean = withHead();
    clean.olum.applyHead("");
    return after === headHtml(clean.document) && !/<template/.test(after);
  },
);

check("useComponent applies the mounted page's head", () => {
  const { Olum, document, olum } = load();
  document.head.innerHTML = BASELINE_HEAD;
  document.body.innerHTML = `<div id="olum-app"></div>`;
  const el = document.createElement("div");
  el.innerHTML = `<span>hi</span>`;
  new Olum().$("#olum-app").use(() => ({
    __OLUM__: {
      compName: "Page",
      getElm: el,
      components: {},
      __head__: () => `<title>From the page</title>`,
    },
    methodsRef: {},
    props: {},
    methods: {},
    hooks: {
      mounted: null,
      unMounted: null,
      isMounted: false,
      isUnMounted: false,
    },
  }));
  return /<title data-olum-head="0">From the page<\/title>/.test(
    headHtml(document),
  );
});

check(
  "a page component with no __head__ still resets the previous route's head",
  () => {
    const { Olum, document, olum } = load();
    document.head.innerHTML = BASELINE_HEAD;
    const before = headHtml(document);
    document.body.innerHTML = `<div id="olum-app"></div>`;
    olum.applyHead(`<title>Previous route</title>`);
    const el = document.createElement("div");
    new Olum().$("#olum-app").use(() => ({
      __OLUM__: { compName: "Page", getElm: el, components: {} },
      methodsRef: {},
      props: {},
      methods: {},
      hooks: {
        mounted: null,
        unMounted: null,
        isMounted: false,
        isUnMounted: false,
      },
    }));
    return headHtml(document) === before;
  },
);

const mkHeadOwner = () => ({
  __OLUM__: { __head__: () => `<title>changed</title>` },
});

check("refreshHead re-applies the head in development", () => {
  const { olum, document } = load();
  document.head.innerHTML = `<title>Olum Project</title>`;
  const comp = mkHeadOwner();
  olum.headOwner = comp;
  olum.headHtml = "";
  olum.refreshHead(comp);
  return document.title === "changed";
});

check("refreshHead re-applies the head in a production build too", () => {
  const { olumRT, document } = load({ dev: false });
  document.head.innerHTML = `<title>Olum Project</title>`;
  const comp = mkHeadOwner();
  olumRT.headOwner = comp;
  olumRT.headHtml = "";
  olumRT.refreshHead(comp);
  return document.title === "changed";
});

check("refreshHead ignores a component that does not own the head", () => {
  const { olum, document } = load();
  document.head.innerHTML = `<title>Olum Project</title>`;
  olum.headOwner = mkHeadOwner();
  olum.headHtml = "";
  olum.refreshHead(mkHeadOwner());
  return document.title === "Olum Project";
});

check("refreshHead does no DOM work when the head is unchanged", () => {
  const { olum, document } = load();
  document.head.innerHTML = `<title>Olum Project</title>`;
  const comp = mkHeadOwner();
  olum.headOwner = comp;
  olum.headHtml = "";
  olum.refreshHead(comp);
  const titleRef = document.querySelector("title");
  olum.refreshHead(comp);
  return (
    document.querySelector("title") === titleRef && document.title === "changed"
  );
});

console.log("\n========================");
const summary = `${passed} passed, ${failed} failed`;
console.log((failed ? red(bold(summary)) : green(bold(summary))) + "\n");

if (failed) {
  const bySection = {};
  failedSections.forEach(({ section, name }) => {
    (bySection[section] = bySection[section] || []).push(name);
  });
  console.log(bold("Failed in:"));
  Object.keys(bySection).forEach((sec) => {
    console.log("  " + red(sec));
    bySection[sec].forEach((name) => console.log("    " + dim("• " + name)));
  });
  console.log("");
}

const EXPECTED_CHECKS = 88;
const total = passed + failed;
if (total !== EXPECTED_CHECKS) {
  console.log(
    yellow(
      `⚠ ran ${total} checks but expected ${EXPECTED_CHECKS} — did a test get dropped?`,
    ) + "\n",
  );
  process.exit(1);
}

process.exit(failed ? 1 : 0);
