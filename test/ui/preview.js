import React from 'react';
import {createRoot} from 'react-dom/client';
import {mockPanel} from './fixtures.js';

// Installed on the preview document only. Unknown routes never reach a service.
window.fetch=mockPanel();
window.__ModuleLoader__={
  load({id,factory}){
    if(id!=='dsh-dfy-memory')throw Error('Unknown plugin');
    const plugin=factory(name=>{
      if(name!=='react')throw Error('Unexpected dependency '+name);
      return React;
    });
    const root=createRoot(document.getElementById('panel'));
    plugin.apply({slots:{
      inject:(slot,register)=>register(),
      register:(spec,render)=>{
        if(spec.name!=='settings.section'||spec.id!=='dfy-memory')throw Error('Wrong settings slot');
        root.render(render());
      },
    }});
  },
};
