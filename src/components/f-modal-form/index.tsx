import type { ModalReactProps } from "@douyinfe/semi-ui/lib/es/modal";
import type { BaseFormProps, FormApi } from "@douyinfe/semi-ui/lib/es/form";
import { Modal, Form, Toast } from "@douyinfe/semi-ui"
import { useRef } from "react";
import React from "react";

interface FModalFormProps<T extends Record<string, any> = {}> {
    modalProps: ModalReactProps;
    formProps: BaseFormProps<T>;
}

export const FModalForm = <T extends Record<string, any> = {}>({ modalProps, formProps }: FModalFormProps<T>): React.ReactElement => {

    const formApiRef = useRef<FormApi<T>>(null)

    const submit = async () => {
        let formData = await formApiRef.current?.validate()
        if (!formData) {
            Toast.error("校验失败！")
            return
        }
        formProps.onSubmit?.(formData)
    }

    return (
        <Modal {...modalProps} onOk={submit}>
            <Form {...formProps} getFormApi={formApi => formApiRef.current = formApi} />
        </Modal>
    );
};
