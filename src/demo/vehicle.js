// Compatibility for older Node tests. Regular CLI jobs never need the GLB generator.
if(typeof module!=='undefined'&&module.exports)
  require('./surface.js')(['create'],()=>require('../../tests/demo-vehicle.cjs'));
