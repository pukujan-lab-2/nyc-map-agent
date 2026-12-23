import config from "./vite.config";
import {defineConfig, type Plugin} from "vite";
const fixture: Plugin = {
 name:"local-notice-fixture", enforce:"pre",
 transform(code,id) {
   if(id.endsWith("/transit/TransitLayer.tsx")) return code.replace('  const selected = useSelectedLine();', '  useEffect(() => { if (new URLSearchParams(location.search).get("noticeDemo") === "A") setSelectedLine("A"); }, []);\n  const selected = useSelectedLine();');
   if(id.endsWith("/transit/LinePanel.tsx")) return 'import {aSkip as archived} from "./alertDiagram.fixtures.json";\n'+code.replace('const list = alerts?.alerts ?? [], outs', 'if(sys && route==="A" && isNow && new URLSearchParams(location.search).get("noticeDemo")==="A") return allLineNotices("A", [], [{...archived,id:"archived-35348",period:"Archived example"} as any], [], sys).map(n=>({...n,title:"Archived example · Uptown A skips seven stops",meta:"Practice only · November 2026"}));\n    const list = alerts?.alerts ?? [], outs');
 }
};
export default defineConfig(env=>{const cfg=config(env);return {...cfg,plugins:[fixture,...cfg.plugins]}})
