// SkillUploadModal：参与页面上传技能（.zip 包）的弹窗私有组件（props 回调式，不入口 store）。
// 职责：选单个 .zip、可选 description、展示「受理 → 轮询到终态」的导入进度与结果。
// 数据请求由父页面注入 onUpload（父内部调 skillService.upload 受理 + getImportStatus 轮询，经 onStatus 回调反馈进度）。
// 成功/失败分支：completed 调 onImported（父页面关弹窗 + 刷新 + Toast）；failed 在本组件展示 error_message 可重试。
// 决策依据：ADR-013、docs/plans/12-skill-full-lifecycle/04-page-upload.md。
import { useState } from 'react';
import { Button, Modal, Space, Spin, TextArea, Upload } from '@douyinfe/semi-ui';
import { IconUpload } from '@douyinfe/semi-icons';
import type { SkillImportStatus, SkillImportStatusDto } from '@/schemas/skill';
import styles from './index.module.less';

export interface SkillUploadModalProps {
  /** 是否可见（由父页面控制） */
  visible: boolean;
  /** 关闭回调（父页面置 false） */
  onCancel: () => void;
  /**
   * 上传并轮询到终态：父页面调 skillService.upload 受理（得 job_id）+ getImportStatus 轮询。
   * onStatus 回调用于反馈非终态进度（pending/claimed）；返回终态 SkillImportStatusDto（completed/failed）。
   */
  onUpload: (
    file: File,
    description: string,
    onStatus?: (s: SkillImportStatusDto) => void,
  ) => Promise<SkillImportStatusDto>;
  /** 导入成功回调（父页面关闭弹窗 + 刷新列表，本组件不在此处 Toast） */
  onImported: (skillName?: string) => void;
}

const ZIP_ACCEPT = '.zip,application/zip';

/** 非终态进度的展示文案（zip 异步 job） */
const STATUS_TEXT: Record<Exclude<SkillImportStatus, 'completed' | 'failed'>, string> = {
  pending: '已受理，排队中…',
  claimed: '解压校验中…',
};

const SkillUploadModal: React.FC<SkillUploadModalProps> = (props) => {
  const { visible, onCancel, onUpload, onImported } = props;
  const [desc, setDesc] = useState('');
  const [zip, setZip] = useState<File | null>(null);
  const [running, setRunning] = useState(false); // 上传受理 + 轮询中
  const [progress, setProgress] = useState<SkillImportStatus | null>(null); // 非终态进度展示
  const [error, setError] = useState<string | null>(null);

  const handleFilesChange = (data: { fileList: Array<{ fileInstance?: File }> }) => {
    setZip(data.fileList?.[0]?.fileInstance ?? null);
    setError(null);
  };

  const handleSubmit = async () => {
    if (!zip) {
      setError('请选择技能 zip 包');
      return;
    }
    if (!zip.name.toLowerCase().endsWith('.zip')) {
      setError('仅支持 .zip 格式的技能包');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const status = await onUpload(zip, desc.trim(), (s) => {
        if (s.status === 'pending' || s.status === 'claimed') setProgress(s.status);
      });
      if (status.status === 'completed') {
        setRunning(false);
        onImported(status.skill_name ?? undefined);
        return;
      }
      // failed：保持打开展示后端错误，可重试
      setProgress(null);
      setError(status.error_message ?? '导入失败，请重试');
      setRunning(false);
    } catch (err) {
      setProgress(null);
      setError(err instanceof Error ? err.message : '导入失败，请重试');
      setRunning(false);
    }
  };

  return (
    <Modal
      title="上传技能"
      visible={visible}
      onCancel={onCancel}
      footer={
        <Space>
          <Button onClick={onCancel}>取消</Button>
          <Button
            type="primary"
            theme="solid"
            loading={running}
            disabled={!zip}
            onClick={handleSubmit}
          >
            上传
          </Button>
        </Space>
      }
      maskClosable={!running}
      width={560}
    >
      <div className={styles.uploadModalBody}>
        <div className={styles.uploadField}>
          <Upload
            accept={ZIP_ACCEPT}
            beforeUpload={() => false}
            onChange={handleFilesChange}
            prompt="选择本地技能 zip 包（单个 .zip 文件）"
          >
            <Button icon={<IconUpload />} disabled={running}>
              选择 zip
            </Button>
          </Upload>
        </div>
        {zip && (
          <div className={styles.uploadZipName} data-testid="upload-zip-name">
            已选择：{zip.name}
          </div>
        )}
        <div className={styles.uploadDesc}>
          <TextArea
            placeholder="可选：技能描述（description）"
            value={desc}
            onChange={(v) => setDesc(v)}
            maxLength={1024}
            showClear
          />
        </div>
        {progress &&
          progress !== 'completed' &&
          progress !== 'failed' &&
          running && (
            <div className={styles.uploadProgress} data-testid="upload-progress">
              <Spin size="small" />
              <span>{STATUS_TEXT[progress]}</span>
            </div>
          )}
        {error && (
          <div className={styles.uploadError} data-testid="upload-error">
            {error}
          </div>
        )}
        <div className={styles.uploadHint}>
          上传 zip 后由后端后台解压校验并落库，前端自动轮询直至完成；校验完成后列表自动刷新。
        </div>
      </div>
    </Modal>
  );
};

export default SkillUploadModal;