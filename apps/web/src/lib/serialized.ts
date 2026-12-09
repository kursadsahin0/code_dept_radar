/** The shape of a value after it has been sent as JSON: dates arrive as ISO strings. */
export type Serialized<T> = T extends Date ? string : T extends readonly (infer U)[] ? Serialized<U>[] : T extends object ? { [K in keyof T]: Serialized<T[K]> } : T;
