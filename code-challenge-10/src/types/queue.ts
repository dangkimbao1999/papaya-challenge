export type MessageConsumer<T> = (message: T) => Promise<void> | void;
