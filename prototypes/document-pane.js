function createDocumentPane(drafts) {
  const byId = id => document.getElementById(id);
  const host = byId("mdEdit");
  const nav = byId("miniNav");
  const headings = "h1,h2,h3,h4,h5,h6";
  let current = 0;
  let editor;
  let ready = false;
  let nodes = [];
  const storageKeys = drafts.map(text => "light-office:prototype:" + text.split("\n")[0]);
  const saved = drafts.map((text, i) => {
    try { return localStorage.getItem(storageKeys[i]) ?? text; }
    catch { return text; }
  });
  drafts.splice(0, drafts.length, ...saved);

  function updateSaveState() {
    const dirty = editor.getValue().trimEnd() !== saved[current].trimEnd();
    byId("docSave").dataset.dirty = String(dirty);
    byId("saveDoc").disabled = !dirty;
    byId("saveState").textContent = dirty ? "未保存" : "已保存";
  }
  function saveDocument() {
    const text = editor.getValue();
    try {
      localStorage.setItem(storageKeys[current], text);
      saved[current] = drafts[current] = text;
      updateSaveState();
    } catch {
      byId("saveState").textContent = "本地保存失败";
    }
  }
  byId("saveDoc").onclick = saveDocument;
  host.addEventListener("keydown", event => {
    if (ready && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveDocument();
    }
  });

  function mark(index) {
    Array.from(nav.children).forEach((button, i) => {
      if (i === index) button.setAttribute("aria-current", "location");
      else button.removeAttribute("aria-current");
    });
  }

  function gotoHeading(index) {
    const target = nodes[index];
    target.scrollIntoView({ block: "start" });
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(true);
    editor.focus();
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    mark(index);
  }

  function updateNavigation() {
    const root = host.querySelector(".vditor-wysiwyg .vditor-reset");
    nodes = root ? [...root.querySelectorAll(headings)] : [];
    nav.replaceChildren(...nodes.map((heading, index) => {
      const button = document.createElement("button");
      const label = document.createElement("span");
      label.textContent = heading.textContent.trim() || "未命名标题";
      button.setAttribute("aria-label", label.textContent);
      const level = Number(heading.tagName[1]);
      button.title = label.textContent;
      button.style.setProperty("--length", (23 - 2.5 * level) + "px");
      button.style.setProperty("--indent", (8 + 8 * (level - 1)) + "px");
      button.append(label);
      button.onclick = () => gotoHeading(index);
      return button;
    }));
    updatePosition();
  }

  function updatePosition() {
    const top = host.querySelector(".vditor-toolbar")?.getBoundingClientRect().bottom + 16;
    const index = nodes.findLastIndex(h => h.getClientRects().length && h.getBoundingClientRect().top <= top);
    mark(Math.max(0, index));
  }
  host.addEventListener("scroll", updatePosition, true);
  document.addEventListener("selectionchange", () => {
    const anchor = getSelection()?.anchorNode;
    if (!host.querySelector(".vditor-wysiwyg")?.contains(anchor) || !anchor) return;
    const index = nodes.findLastIndex(h => h.contains(anchor) ||
      Boolean(h.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING));
    mark(Math.max(0, index));
  });

  editor = new Vditor("mdEdit", {
    mode: "wysiwyg", lang: "zh_CN", cdn: new URL("../mvp_chat/assets/md_wysiwyg/", location.href).href.slice(0,-1),
    height: "100%", cache: { enable: false },
    toolbar: ["undo", "redo", "|", { name: "headings", icon: "段落 ▾", tip: "段落样式" }, "|", "bold", "italic", "|",
      "list", "ordered-list", "|", "link", "upload", "table", "line"],
    upload: {
      accept: "image/png,image/jpeg,image/webp,image/gif",
      multiple: false,
      handler(files) {
        const index = current;
        const file = files[0];
        if (!file || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) return "请选择图片";
        const reader = new FileReader();
        reader.onload = () => {
          if (current === index) {
            editor.insertValue("![图片](" + reader.result + ")", true);
            updateSaveState();
          }
        };
        reader.readAsDataURL(file);
        return null;
      }
    },
    toolbarConfig: { pin: true }, counter: { enable: false },
    preview: { markdown: { sanitize: true }, hljs: { enable: false } },
    after() {
      ready = true;
      editor.setValue(drafts[current], true);
      const toolbar = host.querySelector(".vditor-toolbar");
      new ResizeObserver(() => {
        nav.parentElement.style.setProperty("--toolbar-height", toolbar.offsetHeight + "px");
      }).observe(toolbar);
      toolbar.append(byId("docSave"));
      byId("docSave").hidden = false;
      updateSaveState();
      host.querySelector(".vditor-wysiwyg .vditor-reset").setAttribute("aria-label", "Markdown 正文");
      updateNavigation();
    },
    input() {
      if (ready) {
        updateNavigation();
        updateSaveState();
        updateUsage();
      }
    }
  });
  return {
    add(text, key) {
      let value = text;
      try { value = localStorage.getItem(key) ?? text; } catch {}
      storageKeys.push(key);
      saved.push(value);
      return drafts.push(value) - 1;
    },
    getText() { return ready ? editor.getValue() : drafts[current]; },
    open(index) {
      if (current === index) return;
      if (ready) drafts[current] = editor.getValue();
      current = index;
      if (ready) {
        editor.setValue(drafts[current], true);
        updateSaveState();
      }
      const scroller = host.querySelector(".vditor-wysiwyg");
      if (scroller) scroller.scrollTop = 0;
      updateNavigation();
    }
  };
}
