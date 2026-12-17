#!/usr/bin/env node
import { AgentServer, NodePlatformAdapter, runCliCommands, serveStdio } from '@nuritools/core-sdk/node';
import { getCatalogProducts, SHARED_AI_MODELS } from '@nuritools/catalog';

const files = new NodePlatformAdapter(process.cwd());
const commands = {
  list: async () => getCatalogProducts().map(({id,name,devStatus,webSupport,desktopSupport}) =>
    ({id,name,devStatus,web:webSupport.available,installer:desktopSupport.standaloneInstaller})),
  models: async () => SHARED_AI_MODELS,
  hardware: () => files.capabilities(),
};
const args = process.argv.slice(2);
if (args[0] === 'mcp') {
  serveStdio(new AgentServer({run:commands.list},Object.entries(commands).map(([name,execute]) => ({
    name,execute,description:'Read local launcher ' + name,inputSchema:{type:'object',properties:{}},
  }))));
} else {
  process.exitCode = await runCliCommands(args,commands);
}
