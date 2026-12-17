import React from 'react';
import {renderToString} from 'react-dom/server';
import {Portal} from './Portal';
export {windowsInstallers} from './Portal';

export function render(path:string) {
  return renderToString(<Portal path={path}/>);
}
