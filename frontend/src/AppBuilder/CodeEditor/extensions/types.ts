export type EditorMode = 'binding' | 'code';
export type Level = 'error' | 'warning';
export type Range = { from: number; to: number };
export type Segment = Range & { name: string | number };
export type Literal = string | number | boolean | null | Literal[] | { [key: string]: Literal };

export type Reference = Range & {
  namespace: string;
  segments: Segment[];
  computed: boolean;
  call?: { args: (Range & { literal?: Literal; literalKind?: 'array' | 'object'; spread?: true })[] };
};

export type RootKind = 'binding' | 'runjs' | 'queryField' | 'libraryQuery';
export type RootContext = {
  kind: RootKind;
  isModule: boolean;
  rowNames: string[];
  paramNames: string[];
  queryHasParameters: boolean;
  libraryNames: string[];
};

export type CodeHinterDiagnostic = Range & {
  ruleId: string;
  level: Level;
  message: string;
  help?: string;
  fix?: { label: string; insert: string };
  path: string;
  ignorePath?: string;
  ignoreEntity?: { namespace: 'components' | 'queries'; id: string; versionId?: string };
  reference?: Reference;
};

export type Signature = {
  name: string;
  args: { name: string; type: string; optional?: boolean; oneOf?: string[] }[];
  says: string;
  deprecated: boolean;
};
