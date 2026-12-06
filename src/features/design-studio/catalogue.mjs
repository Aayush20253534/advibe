// Display names are concepts, not approved stock or production parameters.
// Clip coordinates come from the protected Phase 03A draft product templates.
export const studioProducts=Object.freeze([
 {id:"cups",name:"Paper cups",print:"Front wrap",polygon:[[0.300,0.280],[0.700,0.280],[0.650,0.720],[0.350,0.720]]},
 {id:"water",name:"Water bottles",print:"Front label",polygon:[[0.368,0.355],[0.632,0.355],[0.632,0.627],[0.368,0.627]]},
 {id:"napkins",name:"Napkins",print:"Top face",polygon:[[0.160,0.160],[0.790,0.160],[0.790,0.790],[0.160,0.790]]},
 {id:"sugar",name:"Sugar sachets",print:"Packet front",polygon:[[0.340,0.230],[0.660,0.230],[0.660,0.770],[0.340,0.770]]},
 {id:"shirts",name:"T-shirts",print:"Front chest",polygon:[[0.320,0.275],[0.680,0.275],[0.680,0.670],[0.320,0.670]]},
 {id:"cartons",name:"Takeaway cartons",print:"Front panel",polygon:[[0.186,0.297],[0.665,0.214],[0.853,0.429],[0.302,0.537]]},
]);
export const assetFor=(product,view)=>studioProducts.some(p=>p.id===product)&&["blank","example"].includes(view)?
 "assets/advertiser-studio/"+product+"/"+view+".webp":null;
