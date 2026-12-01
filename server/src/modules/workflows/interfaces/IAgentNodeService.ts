import type { Response } from 'express';
import type * as ivm from 'isolated-vm';
import { WorkflowExecutionNode } from '@entities/workflow_execution_node.entity';
import { WorkflowExecution } from '@entities/workflow_execution.entity';
import { User } from '@entities/user.entity';
import { AddLogFunction } from './IWorkflowExecutionsService';

/** A model a provider offers, as shown in the AI model panel. */
export interface AgentModelOption {
  id: string;
  label: string;
}

export interface AgentModelList {
  models: AgentModelOption[];
  defaultModel: string;
  error?: string;
}

/**
 * Configuration for AI model used in agent node
 * Extracted from the AI model data source connected to the agent via the 'ai-model' handle,
 * or via the 'ai-model-backup' handle for the backup model
 */
export interface AgentAIModelConfig {
  /** AI provider (e.g., 'openai', 'anthropic', 'gemini', 'mistral_ai') */
  provider: string;
  /** Model name/identifier (e.g., 'gpt-4', 'claude-3-opus') */
  model: string;
  /** Provider credentials, picked from the decrypted data source options by the provider registry */
  credentials: Record<string, string>;
  /** Sampling temperature (0-1, higher = more random) */
  temperature?: number;
  /** Maximum tokens to generate */
  maxTokens?: number;
  /** Top-p sampling parameter (0-1) */
  topP?: number;
  /** Maximum number of agent steps/iterations */
  maxSteps?: number;
  /** Maximum retry attempts for API calls */
  maxRetries?: number;
  /** Timeout in seconds */
  timeout?: number;
  /** Stop sequences to end generation */
  stopSequences?: string[];
  /** Additional properties from parsedQueryOptions */
  [key: string]: any;
}

/** Records a tool call's result on the tool's node of the canvas. */
export type OnToolExecuted = (
  toolNodeIdOnDefinition: string,
  result: { status: 'ok'; data: unknown },
  state: Record<string, unknown>
) => Promise<void>;

/** The parts of a workflow definition the agent reads to find its model and tools. */
export interface AgentWorkflowDefinition {
  nodes?: Array<{ id: string; data?: { idOnDefinition?: string } }>;
  edges?: Array<{ source: string; target: string; targetHandle?: string | null }>;
  queries?: Array<{ id: string; idOnDefinition: string }>;
}

/** Run the agent on this model instead of the one on its AI model edge (used by evals). */
export interface AgentModelOverride {
  dataSourceId: string;
  model: string;
}

/** How one tool behaves in an override run: a canned result, or the real query. */
export interface AgentToolOverride {
  mode: 'stub' | 'real';
  result?: unknown;
}

/** Everything one agent run needs. EE narrows the log and termination-registry types. */
export interface AgentRunContext<TLog = unknown, TTerminationRegistry = unknown> {
  node: WorkflowExecutionNode;
  state: Record<string, unknown>;
  addLog: AddLogFunction;
  organizationId: string;
  environmentId: string;
  workflowDefinition: AgentWorkflowDefinition;
  /** Null for node previews, which have no tool nodes to update. */
  onToolExecuted: OnToolExecuted | null;
  createAddLogFunction: (logs: TLog[], currentNode?: WorkflowExecutionNode) => AddLogFunction;
  logs: TLog[];
  jsRuntime: { bundleContent?: string | null; isolate?: ivm.Isolate | null; context?: ivm.Context | null };
  executionControl: { terminationRegistry?: TTerminationRegistry | null; executionId?: string | null };
  execution?: WorkflowExecution | null;
  user?: User | null;
  response?: Response | null;
  executionStartTime?: Date | null;
  /** Replaces the model from the AI model edge (and skips the backup model). */
  modelOverride?: AgentModelOverride | null;
  /** Keyed by tool node id on the workflow definition. When set, a tool missing from it is stubbed. */
  toolOverrides?: Record<string, AgentToolOverride> | null;
  /** Stops the model call when it fires, like the step deadline of a recorded run (used by evals). */
  abortSignal?: AbortSignal | null;
}

/** One thing the agent did: a tool call, its final answer, or a retry to fix output that failed the schema. */
export interface AgentStep {
  /** 1-based, in the order things happened. */
  index: number;
  kind: 'tool-call' | 'text' | 'output-retry';
  /** `<provider>/<model>` of the model that answered this step. */
  model: string;
  toolName?: string;
  input?: unknown;
  /** For a tool call, exactly what the model saw (after the tool's transform and size limit). */
  output?: unknown;
  error?: string;
  durationMs: number;
  /** For a tool call in an override run: whether the result was canned or from the real query. */
  source?: 'stub' | 'real';
}

export interface AgentUsage {
  /** All input tokens, including any read from or written to the provider's prompt cache. */
  inputTokens: number;
  /** The part of inputTokens read from the provider's prompt cache. */
  cachedInputTokens: number;
  /** The part of inputTokens written to the provider's prompt cache. */
  cacheWriteInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  /** Model steps in the main loop (output retries not included). */
  stepCount: number;
  /** The step limit the run used: Max steps, plus one when an output schema is set. */
  stepLimit: number;
  /** True when the run switched to the backup model (even if the backup then also failed). */
  usedBackupModel: boolean;
  /** Skills the model loaded with load_skill, in first-load order; present when the node lists skills. */
  skillsLoaded?: string[];
}

/** A document the agent was given, as recorded on the node result (never the contents). */
export interface AgentDocumentSummary {
  name: string;
  type: string;
  sizeBytes: number;
  source: 'upload' | 'url';
}

export interface AgentNodeResult {
  status: 'ok' | 'failed';
  data: unknown;
  /** `rawOutput` is the model's last text when its output did not match the output schema. */
  error?: { message: string; stack?: string; rawOutput?: string };
  steps: AgentStep[];
  usage: AgentUsage;
  /** Present only when documents were attached. */
  documents?: AgentDocumentSummary[];
}

export interface IAgentNodeService {
  executeAgentNode(ctx: AgentRunContext): Promise<AgentNodeResult>;
  listModels(organizationId: string, dataSourceId: string, environmentId: string): Promise<AgentModelList>;
}
