import type { Response } from 'express';
import type * as ivm from 'isolated-vm';
import { WorkflowExecutionNode } from '@entities/workflow_execution_node.entity';
import { WorkflowExecution } from '@entities/workflow_execution.entity';
import { User } from '@entities/user.entity';
import { AddLogFunction } from './IWorkflowExecutionsService';

/**
 * Configuration for AI model used in agent node
 * Extracted from AI model datasource connected to agent via 'ai-model' handle
 */
export interface AgentAIModelConfig {
  /** AI provider (e.g., 'openai', 'anthropic', 'gemini', 'mistral_ai') */
  provider: string;
  /** Model name/identifier (e.g., 'gpt-4', 'claude-3-opus') */
  model: string;
  /** API key for the provider (decrypted from datasource options) */
  apiKey: string;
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
}

export interface AgentNodeResult {
  status: 'ok' | 'failed';
  data: unknown;
  /** `rawOutput` is the model's last text when its output did not match the output schema. */
  error?: { message: string; stack?: string; rawOutput?: string };
}

export interface IAgentNodeService {
  executeAgentNode(ctx: AgentRunContext): Promise<AgentNodeResult>;
}
