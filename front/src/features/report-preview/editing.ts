/** 版本草稿仅作用于当前报告，基线及汇总行只读。 */
import {createContext} from 'react';
export const Editing=createContext<{
  excluded:Set<string>; toggle:(id:string)=>void; busy:boolean;
  change:(id:string,field:string,value:number|null)=>void;
  original:Record<string,Record<string,number>>
} | null>(null);
