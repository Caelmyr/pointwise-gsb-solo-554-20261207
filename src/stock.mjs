const layouts={conflict:{A:0,B:2},parallel:{A:0,B:1}};
const dots={A:0,B:2};
export const targets={A:5,B:7};
export const scratch={A:2,B:3};
export const tiles=Object.freeze(['A','B']);
export const clearBlock=()=>[0,0,0,0];
export function address(layout,tile){
  if(!Object.hasOwn(layouts,layout)||!Object.hasOwn(dots,tile))throw new RangeError('Unknown layout or tile.');
  return layouts[layout][tile];
}
export function slot(layout,tile){return address(layout,tile)%2;}
export function dot(tile){
  if(!Object.hasOwn(dots,tile))throw new RangeError('Unknown paint position.');
  return dots[tile];
}
