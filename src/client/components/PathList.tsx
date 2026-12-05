/**
 * 「追加绝对路径列表」区块：只读的部署项 + 可增删的用户项 + 输入框。
 *
 * 技能根（技能来源页）与指令文件目录（指令来源页）规则相同——绝对路径、目录必须存在、
 * 保存时由 Host 校验，因此共用同一个组件，避免两份实现各自演化。
 *
 * @module dsh-prompt-scope/client/components/PathList
 */
import type { ReactNode } from "react";
import type { Translate } from "../types.ts";
import { Badge, Button, EmptyState, ErrorNotice, Icon, IconButton, TextInput } from "./shared.tsx";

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
	onAdd: (value: string) => void;
	onRemove: (index: number) => void;
	input: { value: string; onChange: (value: string) => void };
	error?: string;
}): ReactNode {
	const { t, spec, values, locked, input } = props;
	return (
		<div className="dps-panelSection">
			<h3 className="dps-panelSectionTitle">
				<span>
					<span className="dps-sectionIcon"><Icon name="folder" size={15} /></span>
					{spec.title}
				</span>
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
			{props.error === undefined ? null : <ErrorNotice message={props.error} />}
			<div className="dps-rowWrap">
				<TextInput
					value={input.value}
					onChange={input.onChange}
					placeholder={spec.placeholder}
					disabled={locked}
					className="dps-grow"
				/>
				<Button disabled={locked} onClick={() => props.onAdd(input.value)}>
					<Icon name="plus" size={14} />
					{t("path.add")}
				</Button>
			</div>
		</div>
	);
}
