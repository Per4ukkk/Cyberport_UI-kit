import {next} from '@vercel/functions';
import settings from './content/site.json' with {type:'json'};
import {siteAccess} from './scripts/site-access.mjs';

export default async function proxy(request){
 const response=await siteAccess(request,settings.access,process.env);
 return response??next({headers:{
  'Cache-Control':'private, no-store',
  'X-Robots-Tag':'noindex, noarchive'
 }});
}
