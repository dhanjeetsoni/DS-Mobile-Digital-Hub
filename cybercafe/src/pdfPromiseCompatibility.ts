// Older Android WebViews can run PDF.js once Promise.withResolvers exists.
// The PDF worker has its own global realm and imports this shim separately.
if (!("withResolvers" in Promise)) {
  Object.defineProperty(Promise, "withResolvers", {
    configurable:true,
    writable:true,
    value:function<T>(this:PromiseConstructor) {
      let resolve!: (value:T|PromiseLike<T>)=>void;
      let reject!: (reason?:unknown)=>void;
      const promise=new this<T>((success,failure)=>{resolve=success;reject=failure;});
      return {promise,resolve,reject};
    },
  });
}

export {};
