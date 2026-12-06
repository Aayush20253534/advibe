export type StudioProduct={id:string;name:string;print:string;polygon:[number,number][]};
export const studioProducts: readonly StudioProduct[];
export const assetFor:(product:string,view:string)=>string|null;
