import type { SideSheetReactProps } from "@douyinfe/semi-ui/lib/es/sideSheet";
import type { BaseFormProps, FormApi } from "@douyinfe/semi-ui/lib/es/form";
import { SideSheet, Form, Toast, Button, Space } from "@douyinfe/semi-ui"
import { useRef } from "react";
import React from "react";
import { IconDelete, IconTick } from "@douyinfe/semi-icons";

// FormApi 回填等场景用动态字段值，泛型约束放宽为 any 是既有约定；此处沿用并显式豁免。
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-empty-object-type */
interface FSidesheetFormProps<T extends Record<string, any> = {}> {
    sideSheetProps: SideSheetReactProps;
    formProps: BaseFormProps<T>;
    onDelete?: () => void;
    hasDelete?: boolean;
    submitting?: boolean;
    /** FormApi 就绪回调：父组件持有 formApi 后可在受控时机调用 setValues 回填（如 preview 解析结果注入表单） */
    onFormApiReady?: (formApi: FormApi<T>) => void;
}

export const FSidesheetForm = <T extends Record<string, any> = {}>({ sideSheetProps, formProps, onDelete, hasDelete, submitting, onFormApiReady }: FSidesheetFormProps<T>): React.ReactElement => {

    const formApiRef = useRef<FormApi<T>>(null)

    const submit = async () => {
        const formData = await formApiRef.current?.validate()
        if (!formData) {
            Toast.error("校验失败！")
            return
        }
        formProps.onSubmit?.(formData)
    }

    const formApiReady = (formApi: FormApi<T>) => {
        formApiRef.current = formApi
        onFormApiReady?.(formApi)
    }

    const footerRender = () => {
        return (
            hasDelete
                ? (
                    <Space style={{ width: '100%' }}>
                        <Button onClick={submit} loading={submitting} theme="solid" icon={<IconTick />} block>提交</Button>
                        <Button onClick={onDelete} loading={submitting} theme="solid" type="danger" icon={<IconDelete />} style={{ width: '30%' }}>删除</Button>
                    </Space>
                )
                : (
                    <Button onClick={submit} loading={submitting} theme="solid" icon={<IconTick />} block>提交</Button>
                )
        )
    }

    return (
        <SideSheet {...sideSheetProps} width={sideSheetProps.width || '40%'} maskClosable closeOnEsc footer={footerRender()}>
            <Form {...formProps} getFormApi={formApiReady} />
        </SideSheet>
    );
};
