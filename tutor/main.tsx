import {useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {FileUp,Images,PenLine,Plus,Download,PanelRight,Archive} from "lucide-react";
import {Excalidraw} from "@excalidraw/excalidraw";

import {Import} from "./Import";
import {Export} from "./Export";
import {Sheets} from "./Sheets";
import {Navigation,usePages} from "./Navigation";

import "./style.css";

import type {Editor} from "./model";

const root=document.getElementById("root")!;
const doc=root.ownerDocument;
function Board(){
 const [api,init]=useState<Editor>();
 const nav=usePages(api);
 const [modal,open]=useState("");
 const sheet=<button title="Новый лист" onClick={()=>open("sheet")}><Plus/><span>Новый лист</span></button>;
 const [jobs,queue]=useState<{file:File;x:number;y:number}[]>([]);
 const [empty,setEmpty]=useState(true);
 const input=useRef<HTMLInputElement>(null);
 const pick=()=>input.current?.click();
 const enqueue=(files:File[],x:number,y:number)=>queue(list=>[...list,...files.map(file=>({file,x,y}))]);
 return <>
 <header className="tb tb-bar">
 <div className="tb-brand"><img src="/mark.svg" alt=""/>Tutor Board</div>
 <div className="tb-actions">
 <button onClick={pick} title="Импорт PDF"><FileUp/><span>Импорт PDF</span></button>
 {sheet}
 <button title="Страницы" aria-pressed={nav.active} onClick={()=>api?.toggleSidebar({name:"pages"})}><PanelRight/><span>Страницы {nav.pages.length||""}</span></button>
 <button className="primary" title="Экспорт PDF" onClick={()=>open("export")}><Download/><span>Экспорт PDF</span></button>
 </div>
 <input ref={input} hidden type="file" accept=".pdf,application/pdf" multiple onChange={e=>{
 if(!api)return;
 const s=api.getAppState();
 enqueue(Array.from(e.target.files||[]),s.width/(2*s.zoom.value)-s.scrollX,s.height/(2*s.zoom.value)-s.scrollY);
 e.target.value="";
 }}/>
 </header>
 <main>
 <Excalidraw handleKeyboardGlobally langCode="ru-RU" onInitialize={init} initialData={{appState:{viewBackgroundColor:"#f8f9fc"}}} onPdfImport={enqueue} onChange={(els,s)=>setEmpty(!els.length&&!s.openSidebar&&s.activeTool.type==="selection")}>
 {api&&<Navigation api={api} {...nav}/>}
 </Excalidraw>
 {empty&&<section className="tb tb-welcome">
 <div className="tb-sketch"><img src="/mark.svg" alt=""/></div>
 <h1>С чего начнём урок?</h1>
 <p>Перетащите PDF на доску или выберите файл</p>
 <div className="tb-row"><button className="primary" onClick={pick}><FileUp/>Импорт PDF</button>{sheet}</div>
 <div className="tb-hints"><span><PenLine/> Ручка <kbd>P</kbd></span><span><Images/> Скриншот <kbd>Ctrl V</kbd></span></div>
 </section>}
 </main>
 {api&&modal==="sheet"&&<Sheets api={api} current={nav.current} close={()=>open("")}/>}
 {api&&modal==="export"&&<Export api={api} doc={doc} current={nav.current} close={()=>open("")}/>}
 {jobs.length>0&&api&&<Import key={jobs.length} api={api} doc={doc} job={jobs[0]} close={()=>queue(list=>list.slice(1))}/>}
 </>;
}
createRoot(root).render(<Board/>);
