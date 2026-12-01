import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Select from '@/_ui/Select';
import { querySelectStyle } from '@/_ui/Select/styles';
import CodeHinter from '@/AppBuilder/CodeEditor';
import { dataqueryService } from '@/_services';
import {
  argumentFields,
  argumentText,
  compareTools,
  decodeSavedTool,
  encodeSavedTool,
  reconcileArguments,
} from './mcpTool';
import './mcp.scss';

const LIST_FALLBACK = 'Could not list the tools';

const fetchTools = async (dataSourceId, environmentId) => {
  const response = await dataqueryService.invoke(dataSourceId, 'listTools', environmentId ?? '', undefined);
  if (response?.status === 'failed') throw new Error(response.errorMessage || LIST_FALLBACK);
  const tools = response?.data ?? response;
  return Array.isArray(tools) ? tools : [];
};

export const Mcp = ({ options, optionsChanged, selectedDataSource, currentEnvironment, darkMode, surface }) => {
  const savedTool = useMemo(() => decodeSavedTool(options?.savedTool), [options?.savedTool]);
  const args = options?.arguments ?? {};
  const fields = useMemo(() => argumentFields(savedTool?.inputSchema), [savedTool]);
  const [tools, setTools] = useState(null);
  const [listError, setListError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState(null);
  const dataSourceId = selectedDataSource?.id;
  const environmentId = currentEnvironment?.id;

  const latestRequest = useRef(0);
  const latestOptions = useRef(options);
  latestOptions.current = options;

  const loadTools = useCallback(async () => {
    const request = ++latestRequest.current;
    setLoading(true);
    setListError(null);
    try {
      const list = await fetchTools(dataSourceId, environmentId);
      if (request !== latestRequest.current) return null;
      setTools(list);
      return list;
    } catch (error) {
      if (request !== latestRequest.current) return null;
      setTools(null);
      setListError(error?.error || error?.message || LIST_FALLBACK);
      return null;
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [dataSourceId, environmentId]);

  useEffect(() => {
    setRefreshNotice(null);
    setTools(null);
    if (dataSourceId) loadTools();
  }, [dataSourceId, loadTools]);

  const toolOptions = useMemo(() => {
    const listed = tools ?? [];
    const all = savedTool && !listed.some((tool) => tool.name === savedTool.name) ? [savedTool, ...listed] : listed;
    return all.map((tool) => ({ value: tool.name, label: tool.title || tool.name }));
  }, [tools, savedTool]);

  const chooseTool = (name) => {
    if (name === savedTool?.name) return;
    const tool = (tools ?? []).find((candidate) => candidate.name === name);
    if (!tool) return;
    setRefreshNotice(null);
    optionsChanged({
      ...options,
      savedTool: encodeSavedTool({ ...tool, savedAt: new Date().toISOString() }),
      arguments: {},
    });
  };

  const setArgument = (name, value) => {
    if (value === argumentText(args[name])) return;
    optionsChanged({ ...options, arguments: { ...args, [name]: value } });
  };

  const refreshTool = async () => {
    if (!savedTool) return;
    setRefreshNotice(null);
    const list = await loadTools();
    if (!list) return;
    const result = compareTools(savedTool, list);
    if (result.status === 'updated') {
      const current = latestOptions.current ?? {};
      const { arguments: kept, removed } = reconcileArguments(current.arguments ?? {}, result.tool.inputSchema);
      optionsChanged({
        ...current,
        savedTool: encodeSavedTool({ ...result.tool, savedAt: new Date().toISOString() }),
        arguments: kept,
      });
      setRefreshNotice({
        tone: 'info',
        text: removed.length ? `Tool updated. Removed fields: ${removed.join(', ')}.` : 'Tool updated.',
      });
    } else if (result.status === 'removed') {
      setRefreshNotice({ tone: 'warning', text: "This tool isn't on the server any more. Choose another tool." });
    } else {
      setRefreshNotice({ tone: 'info', text: 'Tool is up to date.' });
    }
  };

  return (
    <div className="mcp-query-editor" data-cy="mcp-query-editor">
      <div className="mcp-query-editor__row">
        <label className="form-label">Tool</label>
        <div className="mcp-query-editor__picker">
          <Select
            options={toolOptions}
            value={savedTool?.name ?? null}
            onChange={chooseTool}
            width="100%"
            placeholder={loading ? 'Loading tools…' : 'Select a tool'}
            styles={querySelectStyle(surface, darkMode, '100%')}
            useCustomStyles={true}
            isLoading={loading}
            aria-label="Tool"
          />
          <button
            type="button"
            className="btn btn-sm tj-text-xsm mcp-query-editor__refresh"
            onClick={refreshTool}
            disabled={!savedTool || loading}
            data-cy="mcp-refresh-tool"
          >
            Refresh tool
          </button>
        </div>
        {listError && (
          <div className="mcp-query-editor__error" role="alert">
            {listError}
          </div>
        )}
        {refreshNotice && (
          <div
            className={`mcp-query-editor__notice mcp-query-editor__notice--${refreshNotice.tone}`}
            role={refreshNotice.tone === 'warning' ? 'alert' : 'status'}
          >
            {refreshNotice.text}
          </div>
        )}
        {savedTool?.description && <p className="mcp-query-editor__description">{savedTool.description}</p>}
      </div>

      {savedTool && fields.length === 0 && <p className="mcp-query-editor__help">This tool takes no arguments.</p>}

      {savedTool &&
        fields.map((field) => (
          <div className="mcp-query-editor__row" key={`${savedTool.name}:${field.name}`}>
            <label className="form-label">
              {field.name}
              {field.required && <span className="mcp-query-editor__required"> *</span>}
            </label>
            <CodeHinter
              type={field.kind === 'json' ? 'multiline' : 'basic'}
              lang={field.kind === 'json' ? 'javascript' : undefined}
              height={field.kind === 'json' ? 120 : undefined}
              initialValue={argumentText(args[field.name])}
              placeholder={field.placeholder}
              onChange={(value) => setArgument(field.name, value)}
              componentName={`mcp::${field.name}`}
            />
            {field.helpText && <small className="mcp-query-editor__help">{field.helpText}</small>}
          </div>
        ))}
    </div>
  );
};
