// 维护本机编码条目并预览十位账号，预览只读且不占号。
import { useId, useRef, useState } from 'react';
import { Button, Input, type InputRef } from 'antd';
import { AdminSelect } from '../../shared/AdminSelect';
import {
    BankOutlined,
    ReadOutlined,
    CalendarOutlined,
    NumberOutlined,
    InfoCircleOutlined,
    LockOutlined,
} from '@ant-design/icons';
import { AdminModal } from '../../shared/AdminModal';
import { AdminRulePreview } from '../../shared/AdminDisplay';
import { usePageLeave } from '../../shared/usePageLeave';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { type Catalog, type Entry, type Kind, labels, pendingNotice, nextCode, validate, widths } from './codes';
import styles from './codes.module.css';

type Props = { close: () => void };

// 四段均由页面提供已格式化的字符串，示例不依赖本机字典。
export function Formula({
    year,
    school,
    major,
    number,
    preview = false,
}: {
    year: string;
    school?: Entry;
    major?: Entry;
    number: string;
    preview?: boolean;
}) {
    return (
        <div className={styles.formula}>
            <AdminRulePreview
                preview={preview}
                parts={[
                    {
                        icon: <CalendarOutlined aria-hidden />,
                        label: '入学年份',
                        code: year.slice(-2),
                        note: year + ' 年',
                    },
                    {
                        icon: <BankOutlined aria-hidden />,
                        label: '学校编码',
                        code: school?.code ?? '',
                        note: school?.name ?? '请选择学校',
                    },
                    {
                        icon: <ReadOutlined aria-hidden />,
                        label: '专业编码',
                        code: major?.code ?? '',
                        note: major?.name ?? '请选择专业',
                    },
                    {
                        icon: <NumberOutlined aria-hidden />,
                        label: '学生序号',
                        code: number,
                        note: preview ? (number ? '第 ' + Number(number) + ' 人' : '请输入序号') : undefined,
                    },
                ]}
            />
        </div>
    );
}

// 仅允许选取本机启用项，输入未完成时清除完整结果。
export function Preview({ data, close, pending }: Props & { data: Catalog; pending: boolean }) {
    const sequenceErrorId = useId();
    const schools = data.school.filter((x) => x.enabled);
    const majors = data.major.filter((x) => x.enabled);
    const [year, setYear] = useState('2023');
    const [school, setSchool] = useState(schools[0]?.code);
    const [major, setMajor] = useState(majors[0]?.code);
    const [seq, setSeq] = useState('001');

    const valid = /^[0-9]{1,3}$/.test(seq) && Number(seq) > 0;
    function picker(kind: Kind, items: Entry[], value: string | undefined, change: (s: string) => void) {
        const name = labels[kind];
        return (
            <label>
                {name}
                <AdminSelect
                    aria-label={name}
                    disabled={pending || !items.length}
                    value={value}
                    onChange={change}
                    showSearch={{ optionFilterProp: 'label' }}
                    placeholder={'请选择' + name}
                    options={items.map((x) => ({ value: x.code, label: x.name + ' · ' + x.code }))}
                />
                {!items.length && <small>请先新增或启用{name}编码</small>}
            </label>
        );
    }
    return (
        <AdminModal
            open
            width={680}
            title="账号预览"
            onCancel={close}
            footer={
                <Button autoInsertSpace={false} onClick={close}>
                    关闭
                </Button>
            }
        >
            <div className={styles.grid}>
                <label>
                    入学年份
                    <AdminSelect
                        aria-label="入学年份"

                        value={year}
                        onChange={setYear}
                        showSearch={{ optionFilterProp: 'label' }}
                        options={Array.from({ length: 100 }, (_, i) => ({
                            value: String(2000 + i),
                            label: 2000 + i + ' 年',
                        }))}
                    />
                </label>
                {picker('school', schools, school, setSchool)}
                {picker('major', majors, major, setMajor)}
                <label>
                    学生序号
                    <Input
                        aria-label="学生序号"

                        inputMode="numeric"
                        value={seq}
                        onChange={(e) => setSeq(e.target.value)}
                        onBlur={() => valid && setSeq(seq.padStart(3, '0'))}
                        aria-invalid={!valid}
                        aria-describedby={!valid ? sequenceErrorId : undefined}
                        status={valid ? undefined : 'error'}
                    />
                    {!valid && (
                        <small id={sequenceErrorId} role="alert">
                            请输入 001～999 的序号
                        </small>
                    )}
                </label>
            </div>

            <Formula
                preview
                year={year}
                school={schools.find((x) => x.code === school)}
                major={majors.find((x) => x.code === major)}
                number={valid ? seq.padStart(3, '0') : ''}
            />

            <p className={styles.note}>
                <InfoCircleOutlined aria-hidden /> {pending && '编码接口待接入，当前使用规则举例。'}
                仅用于验证编码规则，不占用实际账号。
            </p>
        </AdminModal>
    );
}

// 有关联成员或关联数不可用时，原编码不可更改。
export function EditCode({
    kind,
    rows,
    original,
    pending,
    busy,
    close,
    save,
}: Props & {
    kind: Kind;
    rows: Entry[];
    original?: Entry;
    pending: boolean;
    busy: boolean;
    save: (entry: Entry) => Promise<string>;
}) {
    const label = labels[kind];
    const initial = original ?? { code: pending ? '' : nextCode(kind, rows), name: '', enabled: true };
    const [entry, setEntry] = useState(initial);
    const [checked, check] = useState(false);
    const [error, setError] = useState('');
    const nameErrorId = useId();
    const codeErrorId = useId();
    const nameRef = useRef<InputRef>(null);
    const codeRef = useRef<InputRef>(null);
    const dirty = initial.name !== entry.name.trim() || initial.code !== entry.code;
    const count = original?.associated;
    const locked = !!original && count !== 0;
    const errors = validate(kind, rows, entry, original);
    const ask = useAdminConfirm();
    usePageLeave(dirty, busy);
    async function submit() {
        if (busy) return;
        check(true);
        if (errors.name || errors.code) {
            (errors.name ? nameRef : codeRef).current?.focus();
            return;
        }
        if (pending || (original && !dirty)) return;
        setError(await save({ ...entry, name: entry.name.trim() }));
    }
    return (
        <AdminModal
            open
            width={520}
            title={(original ? '编辑' : '新增') + label}
            okText={original ? '保存' : '确定'}
            cancelText="取消"
            okButtonProps={{ disabled: pending || (!!original && !dirty), autoInsertSpace: false }}
            confirmLoading={busy}
            closable={!busy}
            keyboard={!busy}
            mask={{ closable: false }}
            cancelButtonProps={{ disabled: busy, autoInsertSpace: false }}
            onOk={submit}
            onCancel={async () => {
                if (
                    !busy &&
                    (!dirty ||
                        (await ask('放弃本次修改？', '放弃修改', {
                            content: '未保存的内容将丢失。',
                            cancelText: '继续编辑',
                        })))
                )
                    close();
            }}
        >
            <div className={styles.form}>
                <label>
                    <span className="admin-required">{label}名称</span>
                    <Input
                        ref={nameRef}
                        aria-label={label + '名称'}
                        autoFocus
                        disabled={busy}
                        placeholder={'请输入' + label + '全称'}
                        value={entry.name}
                        aria-required="true"
                        aria-invalid={checked && !!errors.name}
                        aria-describedby={checked && errors.name ? nameErrorId : undefined}
                        status={checked && errors.name ? 'error' : undefined}
                        onChange={(e) => setEntry({ ...entry, name: e.target.value })}
                        onPressEnter={(e) => {
                            if (!e.nativeEvent.isComposing) submit();
                        }}
                    />
                    {checked && errors.name && (
                        <small id={nameErrorId} role="alert">
                            {errors.name}
                        </small>
                    )}
                </label>
                <label>
                    <span className={locked ? undefined : 'admin-required'}>
                        {label}编码 {locked && <LockOutlined aria-label="不可修改" />}
                    </span>
                    <Input
                        ref={codeRef}
                        aria-label={label + '编码'}
                        inputMode="numeric"
                        disabled={locked || busy}
                        value={entry.code}
                        aria-required="true"
                        aria-invalid={checked && !!errors.code}
                        aria-describedby={checked && errors.code ? codeErrorId : undefined}
                        status={checked && errors.code ? 'error' : undefined}
                        onChange={(e) => setEntry({ ...entry, code: e.target.value })}
                        onPressEnter={(e) => {
                            if (!e.nativeEvent.isComposing) submit();
                        }}
                    />
                    {checked && errors.code ? (
                        <small id={codeErrorId} role="alert">
                            {errors.code}
                        </small>
                    ) : (
                        <small>
                            {pending
                                ? pendingNotice
                                : locked
                                  ? count
                                      ? '已有关联成员，编码不可修改'
                                      : '关联人数不可用，暂时锁定原编码'
                                  : !original && entry.code === initial.code
                                    ? '已推荐下一个可用的 ' + widths[kind] + ' 位编码，可手动修改。'
                                    : '请输入 ' + widths[kind] + ' 位数字，保留前导零。'}
                        </small>
                    )}
                </label>
                {error && <p role="alert">{error}</p>}
            </div>
        </AdminModal>
    );
}
