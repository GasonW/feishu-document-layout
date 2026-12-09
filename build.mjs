import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readFile,mkdir,copyFile} from 'node:fs/promises';
const prelude=`'use strict';\nconst {Plugin,MarkdownView,PluginSettingTab,Setting,editorLivePreviewField,editorInfoField,Menu,Notice,setIcon,TFile,FileView,Modal,MarkdownRenderChild,Platform,normalizePath,getFrontMatterInfo,parseYaml}=require('obsidian');\nconst {ViewPlugin,Decoration,WidgetType,EditorView}=require('@codemirror/view');\nconst {StateEffect,StateField,Prec}=require('@codemirror/state');\nconst refreshLayout=StateEffect.define();\n`;
await mkdir(new URL('./dist/',import.meta.url),{recursive:true});
const source=await Promise.all(['layout.js','images.js','metadata.js','editor.js','callouts.js','image-view.js','table-widths.js','html-embeds.js','plugin.js'].map(f=>readFile(new URL(f,import.meta.url),'utf8')));
await build({stdin:{contents:prelude+source.join('\n'),resolveDir:fileURLToPath(new URL('.',import.meta.url))},bundle:true,platform:'node',format:'cjs',target:'es2022',external:['obsidian','electron','@codemirror/*'],outfile:fileURLToPath(new URL('./dist/main.js',import.meta.url))});
for(const file of ['styles.css','manifest.json'])await copyFile(new URL(file,import.meta.url),new URL('./dist/'+file,import.meta.url));
