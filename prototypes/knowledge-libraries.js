const kbStorageKey = "light-office:libraries:v1";
const libraryState = JSON.parse(localStorage.getItem(kbStorageKey) || "null") || {
  current:"design", items:[
    {id:"design", name:"产品设计", path:"示例/产品设计", files:[0,1]},
    {id:"team", name:"团队资料", path:"示例/团队资料", files:[{path:"会议记录.md", text:"# 会议记录\n\n## 待讨论事项\n\n在这里记录本周议题。"}]}
  ]
};
const importedIndices = new WeakMap();
function fileIndex(kb,file) {
  if (typeof file === "number") return file;
  if (!importedIndices.has(file)) {
    const index = documentPane.add(file.text, "light-office:document:" + JSON.stringify([kb.id,kb.path,file.path]));
    docs[index] = {title:file.path.replace(/\.(md|markdown)$/i,""), imported:true};
    importedIndices.set(file,index);
  }
  return importedIndices.get(file);
}
function setupLibraries() {
  let editingId;
  let selectedFiles;
  function libraryButton(k) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "kbChoice";
    const text = document.createElement("span");
    text.className = "kbText";
    const name = document.createElement("strong");
    name.textContent = k.name;
    const detail = document.createElement("small");
    detail.textContent = k.files.length + " 篇文档";
    text.append(name, detail);
    button.append(icon("folder"), text);
    button.title = k.path;
    return button;
  }
  function refresh() {
    const selected = libraryState.items.find(k => k.id === libraryState.current);
    $("kbCurrent").textContent = selected?.name || "尚未添加知识库";
    $("kbSwitch").replaceChildren(...libraryState.items.map(k => {
      const button = libraryButton(k);
      button.setAttribute("aria-pressed", String(k === selected));
      button.onclick = () => {
        try { commit(libraryState.items, k.id); }
        catch (error) { alert(error.message); }
        $("kbPicker").open = false;
        $("kbPicker").querySelector("summary").focus();
      };
      return button;
    }));
    if (!selected && !libraryState.items.length) $("kbSwitch").textContent = "请在设置中添加知识库";
    renderLibrary();
  }
  function commit(items,current) {
    try { localStorage.setItem(kbStorageKey,JSON.stringify({items,current})); }
    catch { throw new Error("浏览器存储空间不足或不可用，无法保存知识库。"); }
    Object.assign(libraryState,{items,current});
    refresh();
  }
  function edit(id) {
    const kb = libraryState.items.find(k=>k.id===id);
    editingId = kb?.id;
    selectedFiles = null;
    $("kbDirectory").value = "";
    $("kbName").value = kb?.name || "";
    $("kbPath").value = kb?.path || "";
    $("kbRemove").hidden = !kb;
    $("kbSubmit").textContent = kb ? "保存更改" : "创建知识库";
    $("kbError").textContent = "";
    $("kbList").replaceChildren(...libraryState.items.map(k=>{
      const b=libraryButton(k);
      b.setAttribute("aria-pressed",String(k.id===editingId));
      b.onclick=()=>edit(k.id);
      return b;
    }));
  }
  document.addEventListener("pointerdown", event => {
    if (!$("kbPicker").contains(event.target)) $("kbPicker").open = false;
  });
  $("kbPicker").onkeydown = event => {
    if (event.key === "Escape" && $("kbPicker").open) {
      event.stopPropagation();
      $("kbPicker").open = false;
      $("kbPicker").querySelector("summary").focus();
    }
  };
  $("kbManage").onclick=()=>{$("kbPicker").open=false;edit(libraryState.current);$("kbDialog").showModal();};
  $("kbNew").onclick=()=>{edit(null);$("kbName").focus();};
  $("kbClose").onclick=()=>$("kbDialog").close();
  $("kbBrowse").onclick=()=>$("kbDirectory").click();
  $("kbDirectory").onchange=()=>{
    const files=Array.from($("kbDirectory").files);
    if(!files.length)return;
    const root=files[0].webkitRelativePath.split("/")[0];
    selectedFiles=files.filter(f=>/\.(md|markdown)$/i.test(f.name));
    $("kbPath").value=root;
    if(!$("kbName").value.trim())$("kbName").value=root;
    $("kbError").textContent="已选 "+selectedFiles.length+" 篇 Markdown 文档";
  };
  $("kbPath").oninput=()=>{selectedFiles=null;};
  $("kbForm").onsubmit=async event=>{
    event.preventDefault();
    const name=$("kbName").value.trim(), path=$("kbPath").value.trim();
    if(!name||!path){$("kbError").textContent="请填写名称和目录。";return;}
    const old=libraryState.items.find(k=>k.id===editingId);
    const id=old?.id || crypto.randomUUID();
    $("kbDialog").inert=true;
    try {
      const files=selectedFiles ? await Promise.all(selectedFiles.map(async f=>({path:f.webkitRelativePath.split("/").slice(1).join("/"),text:await f.text()}))) : old?.path===path ? old.files : [];
      const kb={id,name,path,files};
      commit(old?libraryState.items.map(k=>k===old?kb:k):[...libraryState.items,kb],old?libraryState.current:id);
      $("kbDialog").close();
    }catch(e){$("kbError").textContent=e.message;}
    finally{$("kbDialog").inert=false;}
  };
  $("kbRemove").onclick=()=>{
    const kb=libraryState.items.find(k=>k.id===editingId);
    if(!kb||!confirm("从知识库列表移除「"+kb.name+"」？本地文件会保留。"))return;
    const items=libraryState.items.filter(k=>k!==kb);
    try{commit(items,kb.id===libraryState.current?items[0]?.id || null:libraryState.current);edit(libraryState.current);}
    catch(e){$("kbError").textContent=e.message;}
  };
  refresh();
}
