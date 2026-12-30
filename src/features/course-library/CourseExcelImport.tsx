import { ArrowLeftOutlined, DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import { Alert, Button, Radio, Steps } from 'antd';
import { useRef, useState } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { readCourseWorkbook, type WorkbookChapter } from './courseWorkbook';
import { courseImportChanges, preflightCourseExcel, type CourseImportMode } from './courseExcelImport';
import { countTasks, type DraftChapter } from './courseDraftRows';

type Props = {
    courseName: string;
    chapters: DraftChapter[];
    onApply: (rows: WorkbookChapter[], mode: CourseImportMode) => void;
    onClose: () => void;
};

// 预检同时比较两种方式，最终确认只展示所选方式的影响。
function changesText(chapters: DraftChapter[], rows: WorkbookChapter[], mode: CourseImportMode) {
    const { added, kept, changed, removed } = courseImportChanges(chapters, rows, mode);
    return mode === 'append'
        ? '追加将新增 ' + added + ' 项任务，保留现有章节。'
        : '替换时新增 ' +
              added +
              ' 项、沿用 ' +
              kept +
              ' 项、修改性质 ' +
              changed +
              ' 项、移除 ' +
              removed +
              ' 项任务。';
}

// 读取单课工作簿，校验、预览并确认替换草稿中的章节。
export default function CourseExcelImport({ courseName, chapters, onApply, onClose }: Props) {
    const [step, setStep] = useState(0);
    const [mode, setMode] = useState<CourseImportMode>('append');
    const [file, setFile] = useState<File>();
    const [result, setResult] = useState<ReturnType<typeof preflightCourseExcel>>();
    const [error, setError] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const drop = useRef<HTMLButtonElement>(null);
    const [busy, setBusy] = useState(false);
    const token = useRef(0);
    const ask = useAdminConfirm();
    const replace = mode === 'replace' && !!chapters.length;
    const original = countTasks(chapters);
    const total = (result?.ordered.length ?? 0) + (replace ? 0 : chapters.length);
    const tasks = (result?.taskCount ?? 0) + (replace ? 0 : original);
    const overflow = total > 100 || tasks > 1000;
    const removed = chapters.filter((c, i) => result?.ordered[i]?.chapterName !== c.name);
    const refs = removed.reduce(
        (n, ch) =>
            n + (ch.library_materials?.length ?? 0) + (ch.reference_links?.length ?? 0) + (ch.uploads?.length ?? 0),
        0,
    );
    const ready = result && !result.errors.length;
    useLocalDraft(!!file);
    function close() {
        token.current++;
        onClose();
    }
    // 仅清除本次选择和预检，不改动课程草稿。
    function resetFile() {
        token.current++;
        setBusy(false);
        setFile(undefined);
        setResult(undefined);
        setMode('append');
        setError('');
        setStep(0);
        requestAnimationFrame(() => drop.current?.focus());
    }

    function choose(next?: File) {
        if (!next) return;
        token.current++;
        setBusy(false);
        setResult(undefined);
        setMode('append');
        setStep(0);
        const problem = !/\.xlsx$/i.test(next.name)
            ? '请选择 .xlsx 文件'
            : !next.size
              ? '文件为空，请重新选择'
              : next.size > 10 * 1024 * 1024
                ? '文件不能超过 10 MB'
                : '';
        setFile(problem ? undefined : next);
        setError(problem);
    }
    async function proceed() {
        if (!file || busy) return;
        if (!step) {
            const id = ++token.current;
            setBusy(true);
            setError('');
            try {
                const preview = preflightCourseExcel(await readCourseWorkbook(file));
                if (id === token.current) {
                    setResult(preview);
                    setStep(1);
                }
            } catch (e) {
                if (id === token.current) {
                    setResult({
                        ordered: [],
                        taskCount: 0,
                        errors: [e instanceof Error ? e.message : '预检失败，请重新选择。'],
                    });
                    setStep(1);
                }
            } finally {
                if (id === token.current) setBusy(false);
            }
            return;
        }
        if (!ready) return;
        if (step === 1) {
            setStep(2);
            return;
        }
        if (overflow) return;
        const id = token.current;
        if (
            replace &&
            !(await ask('替换当前课程章节？', '确认替换', {
                content:
                    chapters.length +
                    ' 章 · ' +
                    original +
                    ' 项任务将替换为 ' +
                    total +
                    ' 章 · ' +
                    tasks +
                    ' 项任务。' +
                    changesText(chapters, result.ordered, mode),
            }))
        )
            return;
        if (id !== token.current) return;
        token.current++;
        onApply(result.ordered, mode);
    }
    const action = step === 0 ? '预检文件' : step === 1 ? '下一步' : replace ? '替换当前课程章节' : '确认追加';
    return (
        <AdminModal
            open
            destroyOnHidden
            title="Excel 单课导入"
            className="ce-import-dialog"
            width={720}
            onCancel={close}
            footer={
                <div className="ce-row ce-import-footer">
                    <Button onClick={close}>取消导入</Button>
                    <div className="ce-tools">
                        {step > 0 && (
                            <Button icon={<ArrowLeftOutlined aria-hidden />} onClick={() => setStep(step - 1)}>
                                上一步
                            </Button>
                        )}
                        <Button
                            aria-label={action}
                            key={action}
                            type={step === 2 && replace ? 'default' : 'primary'}
                            danger={step === 2 && replace}
                            loading={busy}
                            disabled={!file || (step > 0 && !ready) || (step === 2 && overflow)}
                            onClick={proceed}
                        >
                            {action}
                        </Button>
                    </div>
                </div>
            }
        >
            <Steps
                className="ce-import-steps"
                current={step}
                size="small"
                items={['选择文件', '数据预检', '确认导入'].map((title) => ({ title }))}
            />
            <div className="ce-row ce-import-current">
                <strong>{courseName || '未命名课程'}</strong>
                <span>
                    已有 {chapters.length} 章 · {original} 项任务
                </span>
            </div>
            <input
                type="file"
                hidden
                accept=".xlsx"
                aria-label="选择 Excel 文件"
                ref={input}
                onChange={(e) => {
                    choose(e.target.files?.[0]);
                    e.target.value = '';
                }}
            />
            {step === 0 ? (
                <>
                    <div className="ce-row">
                        <strong>单课章节模板</strong>
                        <Button
                            href="/course-chapter-template.xlsx"
                            download="单课章节导入模板.xlsx"
                            icon={<DownloadOutlined aria-hidden />}
                        >
                            下载模板
                        </Button>
                    </div>
                    <p className="ce-import-hint">
                        任务名前可加【必做】或【选做】，兼容【必修】【选修】和英文方括号。每行一项，默认必做、30
                        分钟，可调整。
                    </p>
                    <button
                        ref={drop}
                        className="ce-drop"
                        type="button"
                        onClick={() => input.current?.click()}
                        disabled={busy}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                            e.preventDefault();
                            if (!busy) choose(e.dataTransfer.files[0]);
                        }}
                    >
                        <UploadOutlined aria-hidden />
                        {file ? file.name : '点击选择或拖放文件'}
                        <small>{file ? '重新选择' : 'Excel 工作簿 · .xlsx · 最大 10 MB'}</small>
                    </button>
                </>
            ) : null}
            {error && <Alert type="error" title={error} />}
            {step > 0 && file && (
                <div className="ce-row ce-import-file">
                    <strong>{file.name}</strong>
                    <Button onClick={resetFile}>重新选择</Button>
                </div>
            )}
            {step === 1 && result && (
                <>
                    <div className="ce-import-current ce-import-counts">
                        <span>
                            <b>{result.ordered.length}</b>导入章节
                        </span>
                        <span>
                            <b>{result.taskCount}</b>导入任务
                        </span>
                        <span>
                            <b className={ready ? 'ce-import-success' : 'ce-import-error'}>{result.errors.length}</b>
                            异常项
                        </span>
                    </div>
                    {ready ? (
                        <div>
                            <strong role="status" className="ce-import-success">
                                预检通过
                            </strong>
                            <div>{changesText(chapters, result.ordered, 'append')}</div>
                            {!!chapters.length && <div>{changesText(chapters, result.ordered, 'replace')}</div>}
                        </div>
                    ) : (
                        <div role="alert" className="ce-import-error">
                            {result.errors.map((text, i) => (
                                <div key={i}>{text}</div>
                            ))}
                        </div>
                    )}
                    {!!result.ordered.length && (
                        <div className="ce-review-grid">
                            <table>
                                <thead>
                                    <tr>
                                        <th>序号</th>
                                        <th>章节名称</th>
                                        <th>任务数</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.ordered.map((row) => (
                                        <tr key={row.rowNumber}>
                                            <td>{row.chapterNo}</td>
                                            <td>{row.chapterName}</td>
                                            <td>{row.tasks.length}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}
            {step === 2 && result && (
                <>
                    {!!chapters.length && (
                        <>
                            <h4>导入方式</h4>
                            <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)}>
                                <Radio value="append">追加章节</Radio>
                                <Radio value="replace">替换已有章节</Radio>
                            </Radio.Group>
                        </>
                    )}
                    <div className="ce-import-current">
                        导入后共 {total} 章 · {tasks} 项任务
                    </div>
                    <div role="status">{changesText(chapters, result.ordered, mode)}</div>
                    {overflow && (
                        <div role="alert" className="ce-import-error">
                            {total > 100 && !replace
                                ? '追加后超过 100 章，请减少章节或选择替换。'
                                : '导入后不能超过 100 章或 1000 项任务，请调整文件或导入方式。'}
                        </div>
                    )}
                    {replace && (
                        <div className="ce-import-error">
                            同位置同名保留原记录与时长。带标记更新任务性质，未标记沿用原值。将移除 {removed.length}{' '}
                            个原章节及其 {refs} 项资料关联。保存课程后生效。
                        </div>
                    )}
                </>
            )}
        </AdminModal>
    );
}
