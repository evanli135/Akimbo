// The names the interface uses for field and event-data types: the words a
// programmer expects (float, integer, unsigned, bool, string), one place.
// Stored projects keep the short internal ids (`int`, `text`, `number`, …).

import type { DataType, FieldType } from './types';

export const TYPE_NAME: Record<FieldType, string> = {
  float: 'float',
  int: 'integer',
  uint: 'unsigned',
  bool: 'bool',
  text: 'string',
  vec2: 'vec2',
  enum: 'enum',
  color: 'color',
  asset: 'asset',
  nodeRef: 'node ref',
  stageRef: 'stage ref',
  classRef: 'class ref',
  clip: 'clip',
  bindings: 'bindings',
  tilegrid: 'tile grid',
  palette: 'palette',
  specialCells: 'cell map',
  scenery: 'scenery',
  textList: 'string list',
  numberList: 'float list',
  sceneryLayers: 'layers',
};

export const DATA_TYPE_NAME: Record<DataType, string> = {
  number: 'float',
  bool: 'bool',
  text: 'string',
  vec2: 'vec2',
};

export const typeName = (t: string): string => TYPE_NAME[t as FieldType] ?? DATA_TYPE_NAME[t as DataType] ?? t;
