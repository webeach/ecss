declare module '*.ecss' {
  /** Shape of the object returned by any `@block` or `@element` helper. */
  interface EcssBlockResult {
    class: string;
    cssVariables: Record<string, string>;
    dataAttributes: Record<string, string | boolean>;
  }

  /**
   * A factory for a single `@element` — callable, returns an `EcssBlockResult`
   * with only the class name (cssVariables and dataAttributes are empty `{}`).
   */
  type EcssElementHelper = () => EcssBlockResult;

  /**
   * A factory for a `@block` — callable with optional params AND can have
   * named properties for each `@element` declared inside the block.
   */
  type EcssBlockHelper = ((
    params?: Record<string, unknown>,
  ) => EcssBlockResult) & {
    [elementName: string]: EcssElementHelper;
  };

  export const blocks: Record<string, EcssBlockHelper>;
}
