/**
 * 「追加绝对路径列表」区块：只读的部署项 + 可增删的用户项；添加路径走弹层。
 *
 * 技能根（技能来源页）与指令文件目录（指令来源页）规则相同——绝对路径、目录必须存在、
 * 保存时由 Host 校验，因此共用同一个组件，避免两份实现各自演化。
 *
 * @module dsh-prompt-scope/client/components/PathList
 */
import { useState } from "react";
import type { ReactNode } from "react";
import type { Translate } from "../types.ts";
import { Badge, Button, EmptyState, ErrorNotice, Icon, IconButton, Modal, TextInput } from "./shared.tsx";

/** 一个「追加路径列表」区块的文案定义（标题、说明与空状态都由调用方给）。 */
export interface PathListSpec {
	title: string;
	hint: string;
	placeholder: string;
	empty: string;
	/** 部署配置里的只读项。 */
	deployment: string[];
}

/** 追加路径列表区块。 */
export function PathListSection(props: {
	t: Translate;
	spec: PathListSpec;
	values: string[];
	locked: boolean;
	/** 校验并追加一项；成功返回 undefined，失败返回弹层内展示的错误文案。 */
	onAdd: (value: string) => string | undefined;
	onRemove: (index: number) => void;
}): ReactNode {
	const { t, spec, values, locked } = props;
	const [open, setOpen] = useState(false);
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | undefined>(undefined);

	const openAdd = (): void => {
		setValue("");
		setError(undefined);
		setOpen(true);
	};
	const closeAdd = (): void => {
		setOpen(false);
		setValue("");
		setError(undefined);
	};
	const submitAdd = (): void => {
		const failure = props.onAdd(value);
		if (failure !== undefined) {
			setError(failure);
			return;
		}
		closeAdd();
	};

	return (
		<div className="dps-panelSection">
			<h3 className="dps-panelSectionTitle">
				<span>
					<span className="dps-sectionIcon"><Icon name="folder" size={15} /></span>
					{spec.title}
				</span>
				<Button disabled={locked} onClick={openAdd}>
					<Icon name="plus" size={14} />
					{t("path.add")}
				</Button>
			</h3>
			<div className="dps-hint">{spec.hint}</div>
			{spec.deployment.length === 0 ? null : (
				<div className="dps-stack">
					{spec.deployment.map((path) => (
						<div key={`deploy:${path}`} className="dps-card">
							<div className="dps-cardBody dps-rowWrap">
								<span className="dps-mono">{path}</span>
								<span className="dps-grow" />
								<Badge>{t("path.deploymentReadonly")}</Badge>
							</div>
						</div>
					))}
				</div>
			)}
			{values.length === 0 ? (
				<EmptyState icon="folder" title={spec.empty} />
			) : (
				<div className="dps-stack">
					{values.map((path, index) => (
						<div key={`${path}:${String(index)}`} className="dps-card">
							<div className="dps-cardBody dps-rowWrap">
								<span className="dps-mono">{path}</span>
								<span className="dps-grow" />
								<IconButton
									icon="trash"
									label={t("path.remove")}
									danger
									disabled={locked}
									onClick={() => props.onRemove(index)}
								/>
							</div>
						</div>
					))}
				</div>
			)}
			<Modal
				open={open}
				title={t("path.addTitle")}
				className="dps-modalSmall"
				onClose={closeAdd}
				footer={(
					<>
						<Button onClick={closeAdd}>{t("cancel")}</Button>
						<Button variant="primary" disabled={locked} onClick={submitAdd}>
							{t("path.add")}
						</Button>
					</>
				)}
			>
				<div className="dps-stack">
					<div className="dps-hint">{spec.hint}</div>
					{error === undefined ? null : <ErrorNotice message={error} />}
					<TextInput
						value={value}
						onChange={setValue}
						placeholder={spec.placeholder}
						disabled={locked}
					/>
				</div>
			</Modal>
		</div>
	);
}
