'use client';

import { useState, useEffect, useRef } from 'react';

interface Spec {
  name: string;
  file: string;
  path: string;
}

interface OutputLine {
  text: string;
  type: 'normal' | 'success' | 'error' | 'warning' | 'skipped';
  timestamp: Date;
}

interface Failure {
  endpoint: string;
  issue: string;
  details: string;
}

interface TestResult {
  spec: string;
  type: 'spectral' | 'schemathesis' | 'oasdiff';
  success: boolean;
  summary: {
    errors?: number;
    warnings?: number;
    info?: number;
    hints?: number;
    passed?: number;
    failed?: number;
    total?: number;
  };
  output: OutputLine[];
  failures?: Failure[];
  reportUrl?: string;
  timestamp: Date;
  duration?: number;
}

interface RunningTest {
  spec: string;
  type: 'spectral' | 'schemathesis' | 'oasdiff';
  status: string;
  phase?: string;
  output: OutputLine[];
  startTime: Date;
}

const STORAGE_KEY = 'api-test-dashboard-results';
const MAX_STORED_RESULTS = 50;

function loadResultsFromStorage(): TestResult[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return parsed.map((r: TestResult & { timestamp: string }) => ({
      ...r,
      timestamp: new Date(r.timestamp),
      output: r.output.map((o: OutputLine & { timestamp: string }) => ({
        ...o,
        timestamp: new Date(o.timestamp),
      })),
    }));
  } catch {
    return [];
  }
}

function saveResultsToStorage(results: TestResult[]) {
  if (typeof window === 'undefined') return;
  try {
    const toStore = results.slice(0, MAX_STORED_RESULTS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
  } catch (e) {
    console.warn('Failed to save results to localStorage:', e);
  }
}

export default function Dashboard() {
  const [specs, setSpecs] = useState<Spec[]>([]);
  const [selectedSpec, setSelectedSpec] = useState<string>('');
  const [runningTest, setRunningTest] = useState<RunningTest | null>(null);
  const [results, setResults] = useState<TestResult[]>([]);
  const [activeTab, setActiveTab] = useState<'results' | 'report'>('results');
  const [reportUrl, setReportUrl] = useState<string>('');
  const outputRef = useRef<HTMLDivElement>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const stored = loadResultsFromStorage();
    if (stored.length > 0) {
      setResults(stored);
    }
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    if (isLoaded && results.length > 0) {
      saveResultsToStorage(results);
    }
  }, [results, isLoaded]);

  useEffect(() => {
    fetchSpecs();
  }, []);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [runningTest?.output]);

  async function fetchSpecs() {
    try {
      const res = await fetch('/api/specs');
      const data = await res.json();
      setSpecs(data.specs || []);
      if (data.specs?.length > 0) {
        setSelectedSpec(data.specs[0].name);
      }
    } catch (error) {
      console.error('Failed to fetch specs:', error);
    }
  }

  async function runTest(type: 'spectral' | 'schemathesis' | 'oasdiff') {
    if (!selectedSpec || runningTest) return;

    const startTime = new Date();
    setRunningTest({
      spec: selectedSpec,
      type,
      status: 'Starting...',
      output: [],
      startTime,
    });

    try {
      const response = await fetch(`/api/${type}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec: selectedSpec, maxExamples: 20 }),
      });

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) throw new Error('No reader available');

      let result: Partial<TestResult> = {
        spec: selectedSpec,
        type,
        output: [],
        timestamp: startTime,
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value);
        const lines = text.split('\n');

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;

          try {
            const data = JSON.parse(line.slice(6));

            if (data.type === 'status') {
              setRunningTest(prev => prev ? { ...prev, status: data.message } : null);
            } else if (data.type === 'phase') {
              setRunningTest(prev => prev ? { ...prev, phase: data.phase, status: data.message } : null);
            } else if (data.type === 'output') {
              const outputLine: OutputLine = {
                text: data.line,
                type: data.lineType || 'normal',
                timestamp: new Date(),
              };
              setRunningTest(prev => prev ? {
                ...prev,
                output: [...prev.output, outputLine],
              } : null);
              result.output = [...(result.output || []), outputLine];
            } else if (data.type === 'complete') {
              result = {
                ...result,
                success: data.success,
                summary: data.summary,
                failures: data.failures,
                reportUrl: data.reportUrl,
                duration: Date.now() - startTime.getTime(),
              };
            } else if (data.type === 'error') {
              result.success = false;
            }
          } catch {
            // Skip invalid JSON
          }
        }
      }

      setResults(prev => [result as TestResult, ...prev]);

      if (result.reportUrl) {
        setReportUrl(result.reportUrl);
      }
    } catch (error) {
      console.error('Test failed:', error);
    } finally {
      setRunningTest(null);
    }
  }

  const passedCount = results.filter(r => r.success).length;
  const failedCount = results.filter(r => !r.success).length;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950">
      {/* Decorative background */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl" />
        <div className="absolute top-1/2 -left-40 w-80 h-80 bg-purple-500/10 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 right-1/3 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl" />
      </div>

      {/* Header */}
      <header className="relative border-b border-white/5 backdrop-blur-xl bg-slate-900/50 z-50 overflow-visible">
        <div className="max-w-6xl mx-auto px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="relative">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500 to-violet-600 rounded-xl blur-lg opacity-50" />
                <div className="relative p-2.5 bg-gradient-to-br from-blue-500 to-violet-600 rounded-xl">
                  <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
              </div>
              <div>
                <h1 className="text-xl font-semibold text-white">API Test Dashboard</h1>
                <p className="text-sm text-slate-400">OpenAPI Linting, Contract Testing & Breaking Changes</p>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center gap-3 overflow-visible">
              <div className="relative">
                <select
                  value={selectedSpec}
                  onChange={(e) => setSelectedSpec(e.target.value)}
                  disabled={runningTest !== null}
                  className="appearance-none bg-slate-800/50 border border-slate-700/50 rounded-xl pl-4 pr-10 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/50 disabled:opacity-50 transition-all cursor-pointer hover:bg-slate-800/70"
                >
                  {specs.map((spec) => (
                    <option key={spec.name} value={spec.name}>
                      {spec.name}.json
                    </option>
                  ))}
                </select>
                <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => runTest('spectral')}
                  disabled={runningTest !== null}
                  className="group relative px-5 py-2.5 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 disabled:from-slate-700 disabled:to-slate-700 rounded-xl text-sm font-medium text-white transition-all disabled:cursor-not-allowed shadow-lg shadow-blue-500/25 hover:shadow-blue-500/40 disabled:shadow-none"
                >
                  <span className="flex items-center gap-2">
                    {runningTest?.type === 'spectral' ? <Spinner /> : <SpectralIcon />}
                    Spectral
                  </span>
                </button>
                <InfoTooltip>
                  <strong className="text-blue-400">Spectral</strong> is an OpenAPI linter that validates your API specifications against best practices and custom rules.
                  <ul className="mt-2 space-y-1 text-slate-400">
                    <li>• Checks for errors in your OpenAPI spec</li>
                    <li>• Enforces naming conventions</li>
                    <li>• Validates schema definitions</li>
                    <li>• Identifies missing descriptions</li>
                  </ul>
                </InfoTooltip>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => runTest('schemathesis')}
                  disabled={runningTest !== null}
                  className="group relative px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 disabled:from-slate-700 disabled:to-slate-700 rounded-xl text-sm font-medium text-white transition-all disabled:cursor-not-allowed shadow-lg shadow-emerald-500/25 hover:shadow-emerald-500/40 disabled:shadow-none"
                >
                  <span className="flex items-center gap-2">
                    {runningTest?.type === 'schemathesis' ? <Spinner /> : <TestIcon />}
                    Schemathesis
                  </span>
                </button>
                <InfoTooltip>
                  <strong className="text-emerald-400">Schemathesis</strong> runs property-based contract tests against your live API using your OpenAPI spec.
                  <ul className="mt-2 space-y-1 text-slate-400">
                    <li>• Generates random test data from schemas</li>
                    <li>• Tests all endpoints automatically</li>
                    <li>• Detects response validation errors</li>
                    <li>• Finds edge cases and crashes</li>
                  </ul>
                </InfoTooltip>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => runTest('oasdiff')}
                  disabled={runningTest !== null}
                  className="group relative px-5 py-2.5 bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 disabled:from-slate-700 disabled:to-slate-700 rounded-xl text-sm font-medium text-white transition-all disabled:cursor-not-allowed shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 disabled:shadow-none"
                >
                  <span className="flex items-center gap-2">
                    {runningTest?.type === 'oasdiff' ? <Spinner /> : <OasdiffIcon />}
                    oasdiff
                  </span>
                </button>
                <InfoTooltip>
                  <strong className="text-orange-400">oasdiff</strong> detects breaking API changes by comparing your current spec against the baseline on origin/develop.
                  <ul className="mt-2 space-y-1 text-slate-400">
                    <li>• Compares against origin/develop baseline</li>
                    <li>• Detects removed endpoints or fields</li>
                    <li>• Finds incompatible type changes</li>
                    <li>• Reports errors, warnings, and info</li>
                  </ul>
                </InfoTooltip>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="relative max-w-6xl mx-auto px-6 py-8 z-10">
        {/* Stats Bar */}
        {results.length > 0 && (
          <div className="grid grid-cols-3 gap-4 mb-8">
            <div className="bg-slate-800/30 backdrop-blur border border-slate-700/30 rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-slate-700/50 rounded-lg">
                  <svg className="w-5 h-5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                  </svg>
                </div>
                <div>
                  <p className="text-2xl font-bold text-white">{results.length}</p>
                  <p className="text-xs text-slate-500 uppercase tracking-wide">Total Tests</p>
                </div>
              </div>
            </div>
            <div className="bg-emerald-500/5 backdrop-blur border border-emerald-500/20 rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500/20 rounded-lg">
                  <svg className="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <div>
                  <p className="text-2xl font-bold text-emerald-400">{passedCount}</p>
                  <p className="text-xs text-emerald-400/60 uppercase tracking-wide">Passed</p>
                </div>
              </div>
            </div>
            <div className="bg-red-500/5 backdrop-blur border border-red-500/20 rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-red-500/20 rounded-lg">
                  <svg className="w-5 h-5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </div>
                <div>
                  <p className="text-2xl font-bold text-red-400">{failedCount}</p>
                  <p className="text-xs text-red-400/60 uppercase tracking-wide">Failed</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Running Test Panel */}
        {runningTest && (
          <div className="mb-8 bg-slate-800/30 backdrop-blur border border-slate-700/30 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 bg-slate-800/50 border-b border-slate-700/30 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative">
                  <div className="w-3 h-3 bg-blue-500 rounded-full animate-pulse" />
                  <div className="absolute inset-0 w-3 h-3 bg-blue-500 rounded-full animate-ping" />
                </div>
                <span className="font-medium text-white">
                  Running {runningTest.type} on <span className="text-blue-400">{runningTest.spec}.json</span>
                </span>
              </div>
              <div className="flex items-center gap-4">
                {runningTest.phase && <PhaseIndicator phase={runningTest.phase} />}
                <span className="text-sm text-slate-400">{runningTest.status}</span>
              </div>
            </div>
            <div
              ref={outputRef}
              className="p-4 h-72 overflow-auto font-mono text-sm bg-slate-950/50"
            >
              {runningTest.output.map((line, i) => (
                <OutputLineComponent key={i} line={line} />
              ))}
              <div className="h-4" />
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex bg-slate-800/30 backdrop-blur border border-slate-700/30 rounded-xl p-1">
            <button
              onClick={() => setActiveTab('results')}
              className={`px-5 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'results'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Results ({results.length})
            </button>
            <button
              onClick={() => setActiveTab('report')}
              className={`px-5 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'report'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              HTML Report
            </button>
          </div>

          {results.length > 0 && (
            <button
              onClick={() => {
                if (confirm('Clear all test history?')) {
                  setResults([]);
                  localStorage.removeItem(STORAGE_KEY);
                }
              }}
              className="px-3 py-2 text-xs text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all flex items-center gap-1.5 border border-transparent hover:border-red-500/20"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              Clear History
            </button>
          )}
        </div>

        {/* Content */}
        {activeTab === 'results' ? (
          <div className="space-y-4">
            {results.length === 0 && !runningTest ? (
              <EmptyState />
            ) : (
              results.map((result, index) => (
                <ResultCard
                  key={index}
                  result={result}
                  onViewReport={() => {
                    if (result.reportUrl) {
                      setReportUrl(result.reportUrl);
                      setActiveTab('report');
                    }
                  }}
                />
              ))
            )}
          </div>
        ) : (
          <div className="h-[700px] bg-slate-800/30 backdrop-blur border border-slate-700/30 rounded-2xl overflow-hidden">
            {reportUrl ? (
              <iframe
                src={reportUrl}
                className="w-full h-full border-0 bg-white"
                title="Test Report"
              />
            ) : (
              <div className="h-full flex items-center justify-center">
                <div className="text-center">
                  <div className="w-16 h-16 mx-auto mb-4 bg-slate-800/50 rounded-2xl flex items-center justify-center">
                    <svg className="w-8 h-8 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  </div>
                  <p className="text-slate-400">No report selected</p>
                  <p className="text-sm text-slate-600 mt-1">Run a test to generate a report</p>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

function SpectralIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function TestIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
    </svg>
  );
}

function OasdiffIcon() {
  return (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
    </svg>
  );
}

function InfoTooltip({ children }: { children: React.ReactNode }) {
  const [show, setShow] = useState(false);

  return (
    <div className="relative inline-flex">
      <button
        type="button"
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
        onClick={(e) => {
          e.stopPropagation();
          setShow(!show);
        }}
        className="p-1 text-slate-400 hover:text-slate-200 transition-colors"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </button>
      {show && (
        <div className="absolute z-[100] top-full right-0 mt-2 w-72 p-4 bg-slate-900 border border-slate-600 rounded-xl shadow-2xl text-xs text-slate-300 leading-relaxed">
          <div className="absolute -top-2 right-3">
            <div className="border-8 border-transparent border-b-slate-900" />
          </div>
          {children}
        </div>
      )}
    </div>
  );
}

function PhaseIndicator({ phase }: { phase: string }) {
  const phases = [
    { key: 'examples', label: 'Examples' },
    { key: 'coverage', label: 'Coverage' },
    { key: 'fuzzing', label: 'Fuzzing' },
    { key: 'stateful', label: 'Stateful' },
  ];
  const currentIndex = phases.findIndex(p => p.key === phase);

  return (
    <div className="flex items-center gap-2">
      {phases.map((p, i) => (
        <div key={p.key} className="flex items-center gap-2">
          <div className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-all ${
            i < currentIndex ? 'bg-emerald-500/20 text-emerald-400' :
            i === currentIndex ? 'bg-blue-500/20 text-blue-400' :
            'bg-slate-700/50 text-slate-500'
          }`}>
            {i < currentIndex && (
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            )}
            {i === currentIndex && <div className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-pulse" />}
            {p.label}
          </div>
          {i < phases.length - 1 && (
            <svg className="w-3 h-3 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          )}
        </div>
      ))}
    </div>
  );
}

function OutputLineComponent({ line }: { line: OutputLine }) {
  const colors = {
    normal: 'text-slate-400',
    success: 'text-emerald-400',
    error: 'text-red-400',
    warning: 'text-amber-400',
    skipped: 'text-slate-500',
  };

  return (
    <div className={`${colors[line.type]} leading-relaxed whitespace-pre-wrap`}>
      {line.text}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-24 bg-slate-800/20 backdrop-blur border border-slate-700/30 rounded-2xl">
      <div className="w-20 h-20 mx-auto mb-6 bg-gradient-to-br from-slate-800 to-slate-700 rounded-2xl flex items-center justify-center shadow-xl">
        <svg className="w-10 h-10 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      </div>
      <h3 className="text-xl font-semibold text-white mb-2">No test results yet</h3>
      <p className="text-slate-500 max-w-sm mx-auto">
        Select an OpenAPI spec and click <span className="text-blue-400">Spectral</span>, <span className="text-emerald-400">Schemathesis</span>, or <span className="text-orange-400">oasdiff</span> to run your first test
      </p>
    </div>
  );
}

function ResultCard({ result, onViewReport }: { result: TestResult; onViewReport: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [showFailures, setShowFailures] = useState(true);

  const duration = result.duration ? `${(result.duration / 1000).toFixed(1)}s` : '';

  return (
    <div className={`rounded-2xl border overflow-hidden backdrop-blur transition-all ${
      result.success
        ? 'bg-emerald-500/5 border-emerald-500/20 hover:border-emerald-500/30'
        : 'bg-red-500/5 border-red-500/20 hover:border-red-500/30'
    }`}>
      {/* Header */}
      <div className="px-5 py-4 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
            result.success ? 'bg-emerald-500/10' : 'bg-red-500/10'
          }`}>
            {result.success ? (
              <svg className="w-6 h-6 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg className="w-6 h-6 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            )}
          </div>

          <div>
            <div className="flex items-center gap-3">
              <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold uppercase tracking-wide ${
                result.type === 'spectral'
                  ? 'bg-blue-500/10 text-blue-400 ring-1 ring-blue-500/20'
                  : result.type === 'oasdiff'
                  ? 'bg-orange-500/10 text-orange-400 ring-1 ring-orange-500/20'
                  : 'bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/20'
              }`}>
                {result.type}
              </span>
              <span className="font-semibold text-white">{result.spec}.json</span>
              {duration && (
                <span className="text-xs text-slate-500 bg-slate-800/50 px-2 py-0.5 rounded-md">{duration}</span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-1">
              {result.timestamp.toLocaleString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {result.reportUrl && (
            <button
              onClick={onViewReport}
              className="px-4 py-2 bg-slate-800/50 hover:bg-slate-700/50 border border-slate-700/50 hover:border-slate-600/50 rounded-xl text-sm font-medium text-slate-300 hover:text-white transition-all"
            >
              View Report
            </button>
          )}
          <button
            onClick={() => setExpanded(!expanded)}
            className="px-4 py-2 bg-slate-800/50 hover:bg-slate-700/50 border border-slate-700/50 hover:border-slate-600/50 rounded-xl text-sm font-medium text-slate-300 hover:text-white transition-all flex items-center gap-2"
          >
            <svg className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
            Details
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="px-5 pb-4 flex flex-wrap gap-2">
        {result.type === 'spectral' ? (
          <>
            <StatPill label="Errors" value={result.summary.errors || 0} color="red" />
            <StatPill label="Warnings" value={result.summary.warnings || 0} color="amber" />
            <StatPill label="Info" value={result.summary.info || 0} color="blue" />
            <StatPill label="Hints" value={result.summary.hints || 0} color="slate" />
          </>
        ) : result.type === 'oasdiff' ? (
          <>
            <StatPill label="Errors" value={result.summary.errors || 0} color="red" />
            <StatPill label="Warnings" value={result.summary.warnings || 0} color="amber" />
            <StatPill label="Info" value={result.summary.info || 0} color="orange" />
          </>
        ) : (
          <>
            <StatPill label="Passed" value={result.summary.passed || 0} color="emerald" />
            <StatPill label="Failed" value={result.summary.failed || 0} color="red" />
          </>
        )}
      </div>

      {/* Expandable Content */}
      {expanded && (
        <div className="border-t border-slate-700/30">
          {/* Failures Section */}
          {result.failures && result.failures.length > 0 && (
            <div className="p-5 border-b border-slate-700/30">
              <button
                onClick={() => setShowFailures(!showFailures)}
                className="flex items-center gap-2 text-sm font-semibold text-red-400 mb-4"
              >
                <svg className={`w-4 h-4 transition-transform ${showFailures ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
                {result.failures.length} Failure{result.failures.length > 1 ? 's' : ''} Found
              </button>

              {showFailures && (
                <div className="space-y-3">
                  {result.failures.map((failure, i) => (
                    <FailureCard key={i} failure={failure} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Output Section */}
          <div className="p-5">
            <h4 className="text-sm font-semibold text-slate-400 mb-4 flex items-center gap-2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              Command Output
            </h4>
            <div className="bg-slate-950/50 rounded-xl p-4 max-h-80 overflow-auto font-mono text-xs border border-slate-800/50">
              {result.output.map((line, i) => (
                <OutputLineComponent key={i} line={line} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatPill({ label, value, color }: { label: string; value: number; color: string }) {
  const colors: Record<string, string> = {
    red: 'bg-red-500/10 text-red-400 ring-red-500/20',
    amber: 'bg-amber-500/10 text-amber-400 ring-amber-500/20',
    blue: 'bg-blue-500/10 text-blue-400 ring-blue-500/20',
    orange: 'bg-orange-500/10 text-orange-400 ring-orange-500/20',
    emerald: 'bg-emerald-500/10 text-emerald-400 ring-emerald-500/20',
    slate: 'bg-slate-500/10 text-slate-400 ring-slate-500/20',
  };

  return (
    <div className={`px-3 py-1.5 rounded-lg ring-1 text-xs font-medium ${colors[color]}`}>
      {label}: <span className="font-bold">{value}</span>
    </div>
  );
}

function FailureCard({ failure }: { failure: Failure }) {
  const [showCurl, setShowCurl] = useState(false);

  return (
    <div className="bg-red-500/5 border border-red-500/20 rounded-xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <code className="text-sm font-semibold text-red-300 bg-red-500/10 px-2 py-1 rounded-md">
            {failure.endpoint}
          </code>
          {failure.issue && (
            <p className="text-sm text-slate-400 mt-2">{failure.issue}</p>
          )}
        </div>
        {failure.details && (
          <button
            onClick={() => setShowCurl(!showCurl)}
            className="text-xs text-slate-500 hover:text-slate-300 px-2 py-1 hover:bg-slate-800/50 rounded-md transition-all shrink-0"
          >
            {showCurl ? 'Hide curl' : 'Show curl'}
          </button>
        )}
      </div>
      {showCurl && failure.details && (
        <pre className="mt-3 p-3 bg-slate-950/50 border border-slate-800/50 rounded-lg text-xs text-violet-400 overflow-x-auto">
          {failure.details}
        </pre>
      )}
    </div>
  );
}
