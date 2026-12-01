import fs from 'node:fs/promises';
import path from 'node:path';
import {CONTROL_DATA} from '../ui-kit/control-data.js';
import {BUTTON_VARIANTS,BUTTON_LAYOUTS} from '../ui-kit/data.js';

// Build the login form from the same factories as the component demos. Only its
// field/button data and embedded font/icon resources are available before login.
export async function writeLoginAssets(root,dist){
 const target=path.join(dist,'login');await fs.mkdir(target,{recursive:true});
 const controlData={
  Field:CONTROL_DATA.Field.filter(v=>v.p.Size==='Md'),
  FieldMarkup:CONTROL_DATA.FieldMarkup.filter(v=>v.p.Size==='Md'&&v.p['Left Icon']==='No'&&v.p['Right Icon']==='No'&&v.p.Tokens==='No'),
  icons:{}
 };
 const variants=BUTTON_VARIANTS.filter(v=>v.use==='Primary'&&v.type==='Normal'&&v.size==='Md');
 const layouts=BUTTON_LAYOUTS.filter(v=>v.size==='Md'&&v.text&&v.border&&!v.leftIcon&&!v.rightIcon);
 const source=await Promise.all(['control-core.js','field.js','button.js'].map(name=>fs.readFile(path.join(root,'ui-kit',name),'utf8')));
 const factories=source.map(js=>js.replace(/^import .+;\r?\n/gm,'').replace(/^export /gm,''));
 const script=`// Generated from original UI-kit factories. Do not edit the generated file.\nconst CONTROL_DATA=${JSON.stringify(controlData)};\nconst BUTTON_VARIANTS=${JSON.stringify(variants)};\nconst BUTTON_LAYOUTS=${JSON.stringify(layouts)};\nconst TEXT_STYLES=[];\n${factories.join('\n')}\n
const mount=document.querySelector('#login-controls');
const field=createField({size:'Md',label:'Пароль',ariaLabel:'Пароль',placeholder:'Введите пароль',name:'password',width:'100%'});
field.input.type='password';field.input.autocomplete='current-password';field.input.required=true;
const button=createButton({size:'Md',label:'Войти',leftIcon:false,rightIcon:false});
button.type='submit';button.classList.add('login-submit');
if(mount.dataset.error){field.message.setAttribute('role','alert');field.setValidation(mount.dataset.error);}
mount.replaceChildren(field.element,button);field.input.focus({preventScroll:true});\n`;
 await fs.writeFile(path.join(target,'ui.js'),script);
 const font=await fs.readFile(path.join(root,'Шрифты/WEB/SBSansUI-Regular.woff2'));
 let css=`@font-face{font-family:"SB Sans Interface";font-weight:400;font-style:normal;font-display:swap;src:url("data:font/woff2;base64,${font.toString('base64')}") format("woff2");}\n`;
 css+=(await fs.readFile(path.join(root,'ui-kit/controls.css'),'utf8'))+'\n'+await fs.readFile(path.join(root,'ui-kit/button.css'),'utf8');
 for(const match of [...css.matchAll(/url\("(\.\.\/Icons\/[^"\n]+)"\)/g)]){
  const icon=await fs.readFile(path.resolve(root,'ui-kit',decodeURIComponent(match[1])));
  css=css.split(match[1]).join('data:image/svg+xml;base64,'+icon.toString('base64'));
 }
 css+='\n.cp-field,.cp-field *{box-sizing:border-box}.login-submit{width:100%;margin-top:20px}\n';
 await fs.writeFile(path.join(target,'ui.css'),css);
}
