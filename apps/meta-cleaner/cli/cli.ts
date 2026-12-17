#!/usr/bin/env node
import { AgentServer, NodePlatformAdapter, runCliCommands, serveStdio } from '@nuritools/core-sdk/node';
import { cleanMetadata, inspectMetadata, MAX_IMAGE_BYTES } from '@nuritools/meta-cleaner-core';

const files = new NodePlatformAdapter(process.cwd());
function path(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || /[:\0]/.test(value))
    throw new Error('작업 폴더 안의 상대 경로가 필요합니다.');
  return value;
}

async function read(input: string) {
  if (await files.fileSize(input) > MAX_IMAGE_BYTES) throw new Error('32 MiB limit exceeded');
  return files.readFile(input);
}

async function inspect(args: unknown) {
  const input = path((args as {input?: unknown})?.input);
  return inspectMetadata(await read(input),input);
}

async function clean(args: unknown) {
  const options = args as {
    input?: unknown;
    output?: unknown;
    yes?: unknown;
    preserveOrientation?: unknown;
    'preserve-orientation'?: unknown;
    extractJpegStill?: unknown;
    'extract-jpeg-still'?: unknown;
  };
  if (options?.yes !== true) throw new Error('사본을 저장하려면 --yes 또는 yes=true가 필요합니다.');
  const input = path(options.input);
  const output = path(options.output);
  const preserveOrientation = options.preserveOrientation === true || options['preserve-orientation'] === true;
  const extractJpegStill = options.extractJpegStill === true || options['extract-jpeg-still'] === true;
  const result = await cleanMetadata(await read(input), input, { preserveOrientation, extractJpegStill });
  const extension = output.split('.').pop()?.toLowerCase();
  if (!output.includes('.') || !(result.format === 'jpeg' ? ['jpg','jpeg'].includes(extension!) : extension === result.format))
    throw new Error('원본 형식에 맞는 사본 확장자를 지정하세요.');
  // Explicit confirmation authorizes creating a copy only, never replacing a file.
  await files.exportFile(output,result.cleanedData,false);
  return {output,format:result.format,removedBytes:result.removedBytes,removedFields:result.removedFields,
    orientationPreserved:result.orientationPreserved === true,
    sha256:await files.sha256(result.cleanedData), reportAfter:{...result.reportAfter,fileName:output}};
}

const args = process.argv.slice(2);
if (args[0] === 'mcp') {
  const input = {type:'string',minLength:1};
  const flag = {type:'boolean'};
  serveStdio(new AgentServer({run:inspect},[
    {name:'inspect',description:'Inspect image, PDF, DOCX, XLSX, PPTX or HWPX metadata in a relative file.',
      inputSchema:{type:'object',properties:{input},required:['input']},execute:inspect},
    {name:'clean',description:'Create a new copy after confirmation. Existing files are never replaced.',
      inputSchema:{type:'object',properties:{input,output:input,yes:{const:true},preserveOrientation:flag,extractJpegStill:flag},required:['input','output','yes']},execute:clean},
  ]));
} else {
  process.exitCode = await runCliCommands(args,{inspect,clean});
}
