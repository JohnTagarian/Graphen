import {useId} from 'react';
import type {Job} from '../../api';
import {JobView} from '../../JobView';
import {EmptyState, RelativeTime, formatNumber, shortId} from '../../ui';
import {AnswerText, Citation} from './Answer';
import {outputLabel, toolLabel} from './lib';
import type {Run, Submitted} from './types';

export const EXAMPLES = [
  'What are the main topics covered in these documents?',
  'Which people or organizations are mentioned, and how are they related?',
  'What deadlines, amounts or limits do the documents state?',
];

export function Welcome({onExample}: {onExample: (question: string) => void}) {
  return <EmptyState title="Ask a question about your documents" action={
    <div className="pg-examples" role="group" aria-label="Example questions">
      {EXAMPLES.map(example => <button key={example} type="button" className="sm" onClick={() => onExample(example)}>{example}</button>)}
    </div>}>
    Answers cite the chunks they were built from. Select a citation to read the chunk, its extracted facts and its source file.
  </EmptyState>;
}

function RunMeta({run, topK}: {run: Run; topK?: number}) {
  // The snapshot code comes first: browser tests read it as the saved execution's snapshot.
  return <dl className="pg-meta">
    <div><dt>Snapshot</dt><dd><code title={run.snapshot_id}>{run.snapshot_id}</code></dd></div>
    <div><dt>Retrieval</dt><dd>{toolLabel(run.result.tool)}</dd></div>
    <div><dt>Output</dt><dd>{outputLabel(run.result.output)}</dd></div>
    {topK != null && <div><dt>Top k</dt><dd>{topK}</dd></div>}
    <div><dt>Chunks</dt><dd>{run.result.chunks.length}</dd></div>
    <div><dt>Time</dt><dd title="End-to-end query time; queue waiting excluded">{formatNumber(run.elapsed_ms)} ms</dd></div>
    <div><dt>Config</dt><dd title={run.config_generation}>{shortId(run.config_generation, 8)}</dd></div>
    <div><dt>Job</dt><dd><a href={'?job=' + encodeURIComponent(run.job_id) + '#Activity'} title={run.job_id}>{shortId(run.job_id, 8)}</a></dd></div>
  </dl>;
}

function RequestMeta({request}: {request: Submitted}) {
  return <dl className="pg-meta">
    <div><dt>Snapshot</dt><dd>{request.snapshot_id ? <code title={request.snapshot_id}>{request.snapshot_id}</code> : 'Current at worker execution'}</dd></div>
    <div><dt>Retrieval</dt><dd>{toolLabel(request.tool)}</dd></div>
    <div><dt>Output</dt><dd>{outputLabel(request.output)}</dd></div>
    <div><dt>Top k</dt><dd>{request.top_k}</dd></div>
  </dl>;
}

function Result({run, activeChunk, onCite}: {run: Run; activeChunk: string; onCite: (chunkId: string) => void}) {
  const {result} = run;
  const chips = result.chunks.length > 0 && <p className="pg-cite-row"><span className="muted">Ranked chunks</span>
    {result.chunks.map(chunk => <Citation key={chunk.chunk_id} chunk={chunk} active={chunk.chunk_id === activeChunk} onSelect={onCite}/>)}</p>;
  if (result.status === 'no_evidence') return <div className="pg-result">
    <h3>No evidence found</h3>
    <p className="muted">No chunk in this snapshot matched the question{result.output === 'answer' ? ', so no answer was generated' : ''}.</p>
    {result.answer && result.answer !== 'Do not Answer' && <AnswerText text={result.answer} chunks={result.chunks} active={activeChunk} onCite={onCite}/>}
  </div>;
  if (result.output === 'chunks') return <div className="pg-result">
    <h3>Retrieved evidence</h3>
    <p className="muted">Chunks-only retrieval. No answer generation was requested.</p>
    {chips}
  </div>;
  return <div className="pg-result">
    <h3>Answer</h3>
    {result.answer ? <AnswerText text={result.answer} chunks={result.chunks} active={activeChunk} onCite={onCite}/> : <p className="muted">No answer text was saved.</p>}
  </div>;
}

type TurnProps = {
  run?: Run;
  request?: Submitted;
  loading: boolean;
  error: string;
  activeChunk: string;
  onCite: (chunkId: string) => void;
  onJobUpdate: (job: Job) => void;
  onClear: () => void;
};

/**
 * One execution in the thread. The structure is stable from "submitted" to "saved" so the job status keeps its
 * identity while the saved result opens underneath it.
 */
export function Turn({run, request, loading, error, activeChunk, onCite, onJobUpdate, onClear}: TurnProps) {
  const headingId = useId();
  const question = run?.result.question ?? request?.question ?? '';
  const failed = request?.state === 'failed' || request?.state === 'interrupted';
  const heading = run ? 'Saved execution' : error ? 'Saved execution unavailable' : loading ? 'Opening saved execution' : 'New execution';
  return <section className="pg-turn" aria-labelledby={headingId}>
    <div className="pg-turn-head">
      <h2 id={headingId} className="pg-turn-title">{heading}</h2>
      {run?.created_at && <span className="muted small"><RelativeTime value={run.created_at}/></span>}
      <span className="spacer"/>
      {run && <button type="button" className="ghost sm" onClick={() => {
        sessionStorage.setItem('graphen:question-draft', run.result.question);
        location.hash = 'Impact';
      }}>Add this question to an Impact draft</button>}
    </div>
    {question && <p className="pg-question">{question}</p>}
    {run ? <RunMeta run={run} topK={request?.runId === run.id ? request.top_k : undefined}/> : request && !loading && <RequestMeta request={request}/>}
    {request && <div className="pg-job"><JobView key={request.jobId} jobId={request.jobId} onUpdate={onJobUpdate}/></div>}
    {run ? <Result run={run} activeChunk={activeChunk} onCite={onCite}/>
      : error ? <div className="pg-result" role="alert"><p>{error}</p><p><button type="button" className="sm" onClick={onClear}>Start a new query</button></p></div>
      : loading ? <p className="muted" role="status">Loading saved execution…</p>
      : failed ? <p className="muted">The job ended without a saved result. Its details stay in Activity.</p>
      : <p className="muted">The worker is running this query. The saved answer opens here when it is ready.</p>}
  </section>;
}
