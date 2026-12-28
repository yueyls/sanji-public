/**
 * 右侧栏 tab + 主区 View（看板 / 时间线）
 *
 * ViewEntity 不带 dir、sources、delivers；只读实体、入口、全量事件与实体计数
 * 旧快照里的 sources / delivers / edges / counts.edges 仍可读入，但在读取时归一化掉，不再展示、也不再推导
 * 面板只读账本，不做写操作
 * 两阶段注册：类型走 ctx.sidebarRightTabs.register，正文走 ctx.slots.register，sessionId 是 inject 工厂第一个参数、也是标准工具包的直接 prop
 * 注入面放进 ref 是为了不每次渲染重订订阅
 *
 * 不能用 shell.overlay，Escape 关闭 / 遮罩点击 / 关闭按钮 / role="dialog" 全归框架
 * 工作目录由当前会话的 workingDirectory 和 workingDirectoryHost 投影提供。
 *
 * 解析器必须支持锚点
 * watchView 必须由调用方传路径
 */
window.__ModuleLoader__.load({
  id: '@sanji/dsh-ui-entities',
  factory(require) {
    const React = require('react')
    const { MarkdownText } = require('@deepseek-ai/dsh-client-ui-primitives/client')
    const h = React.createElement
    const sanjiVersion = '0.2.2-dev'
// >>> EMBEDDED js-yaml (BEGIN — 由 tools/embed-yaml.mjs 生成，不要手改) >>>
// 来源：packages/core/node_modules/js-yaml/dist/js-yaml.min.js（js-yaml 4.x · MIT）
// ⚠️ 内联的理由见 tools/embed-yaml.mjs 头注（浏览器 require 只认宿主冻结表）。
// ⚠️ 包装：局部 module/exports ⇒ 走 UMD 的 CJS 分支 ⇒ **不污染 globalThis**。
    var yaml = (function () {
      var module = { exports: {} }
      var exports = module.exports
!function(e,t){"object"==typeof exports&&"undefined"!=typeof module?t(exports):"function"==typeof define&&define.amd?define(["exports"],t):t((e="undefined"!=typeof globalThis?globalThis:e||self).jsyaml={})}(this,function(e){"use strict";function t(e){return e&&e.__esModule&&Object.prototype.hasOwnProperty.call(e,"default")?e.default:e}var n,r,i,o,a,l,u,c,s,p,f,d,h,m,g,y,v,b,A,k,w,x,C,S,I,T,O,j,M,F,E,N,L,_,D,U,q,Y,K,R,H,P,B,W,$={},G={},Z={};function V(){if(n)return Z;function e(t){return(e="function"==typeof Symbol&&"symbol"==typeof Symbol.iterator?function(e){return typeof e}:function(e){return e&&"function"==typeof Symbol&&e.constructor===Symbol&&e!==Symbol.prototype?"symbol":typeof e})(t)}function t(e){return null==e}return n=1,Z.isNothing=t,Z.isObject=function(t){return"object"===e(t)&&null!==t},Z.toArray=function(e){return Array.isArray(e)?e:t(e)?[]:[e]},Z.repeat=function(e,t){for(var n="",r=0;r<t;r+=1)n+=e;return n},Z.isNegativeZero=function(e){return 0===e&&Number.NEGATIVE_INFINITY===1/e},Z.extend=function(e,t){if(t)for(var n=Object.keys(t),r=0,i=n.length;r<i;r+=1){var o=n[r];e[o]=t[o]}return e},Z}function J(){if(i)return r;function e(e,t){var n="",r=e.reason||"(unknown reason)";return e.mark?(e.mark.name&&(n+='in "'+e.mark.name+'" '),n+="("+(e.mark.line+1)+":"+(e.mark.column+1)+")",!t&&e.mark.snippet&&(n+="\n\n"+e.mark.snippet),r+" "+n):r}function t(t,n){Error.call(this),this.name="YAMLException",this.reason=t,this.mark=n,this.message=e(this,!1),Error.captureStackTrace?Error.captureStackTrace(this,this.constructor):this.stack=(new Error).stack||""}return i=1,t.prototype=Object.create(Error.prototype),t.prototype.constructor=t,t.prototype.toString=function(t){return this.name+": "+e(this,t)},r=t}function z(){if(u)return l;u=1;var e=J(),t=["kind","multi","resolve","construct","instanceOf","predicate","represent","representName","defaultStyle","styleAliases"],n=["scalar","sequence","mapping"];return l=function(r,i){var o,a;if(i=i||{},Object.keys(i).forEach(function(n){if(-1===t.indexOf(n))throw new e('Unknown option "'+n+'" is met in definition of "'+r+'" YAML type.')}),this.options=i,this.tag=r,this.kind=i.kind||null,this.resolve=i.resolve||function(){return!0},this.construct=i.construct||function(e){return e},this.instanceOf=i.instanceOf||null,this.predicate=i.predicate||null,this.represent=i.represent||null,this.representName=i.representName||null,this.defaultStyle=i.defaultStyle||null,this.multi=i.multi||!1,this.styleAliases=(o=i.styleAliases||null,a={},null!==o&&Object.keys(o).forEach(function(e){o[e].forEach(function(t){a[String(t)]=e})}),a),-1===n.indexOf(this.kind))throw new e('Unknown kind "'+this.kind+'" is specified for "'+r+'" YAML type.')}}function Q(){if(s)return c;s=1;var e=J(),t=z();function n(e,t){var n=[];return e[t].forEach(function(e){var t=n.length;n.forEach(function(n,r){n.tag===e.tag&&n.kind===e.kind&&n.multi===e.multi&&(t=r)}),n[t]=e}),n}function r(e){return this.extend(e)}return r.prototype.extend=function(i){var o=[],a=[];if(i instanceof t)a.push(i);else if(Array.isArray(i))a=a.concat(i);else{if(!i||!Array.isArray(i.implicit)&&!Array.isArray(i.explicit))throw new e("Schema.extend argument should be a Type, [ Type ], or a schema definition ({ implicit: [...], explicit: [...] })");i.implicit&&(o=o.concat(i.implicit)),i.explicit&&(a=a.concat(i.explicit))}o.forEach(function(n){if(!(n instanceof t))throw new e("Specified list of YAML types (or a single Type object) contains a non-Type object.");if(n.loadKind&&"scalar"!==n.loadKind)throw new e("There is a non-scalar type in the implicit list of a schema. Implicit resolving of such types is not supported.");if(n.multi)throw new e("There is a multi type in the implicit list of a schema. Multi tags can only be listed as explicit.")}),a.forEach(function(n){if(!(n instanceof t))throw new e("Specified list of YAML types (or a single Type object) contains a non-Type object.")});var l=Object.create(r.prototype);return l.implicit=(this.implicit||[]).concat(o),l.explicit=(this.explicit||[]).concat(a),l.compiledImplicit=n(l,"implicit"),l.compiledExplicit=n(l,"explicit"),l.compiledTypeMap=function(){var e={scalar:{},sequence:{},mapping:{},fallback:{},multi:{scalar:[],sequence:[],mapping:[],fallback:[]}};function t(t){t.multi?(e.multi[t.kind].push(t),e.multi.fallback.push(t)):e[t.kind][t.tag]=e.fallback[t.tag]=t}for(var n=0,r=arguments.length;n<r;n+=1)arguments[n].forEach(t);return e}(l.compiledImplicit,l.compiledExplicit),l},c=r}function X(){if(f)return p;f=1;var e=z();return p=new e("tag:yaml.org,2002:str",{kind:"scalar",construct:function(e){return null!==e?e:""}})}function ee(){if(h)return d;h=1;var e=z();return d=new e("tag:yaml.org,2002:seq",{kind:"sequence",construct:function(e){return null!==e?e:[]}})}function te(){if(g)return m;g=1;var e=z();return m=new e("tag:yaml.org,2002:map",{kind:"mapping",construct:function(e){return null!==e?e:{}}})}function ne(){if(v)return y;v=1;var e=Q();return y=new e({explicit:[X(),ee(),te()]})}function re(){if(A)return b;A=1;var e=z();return b=new e("tag:yaml.org,2002:null",{kind:"scalar",resolve:function(e){if(null===e)return!0;var t=e.length;return 1===t&&"~"===e||4===t&&("null"===e||"Null"===e||"NULL"===e)},construct:function(){return null},predicate:function(e){return null===e},represent:{canonical:function(){return"~"},lowercase:function(){return"null"},uppercase:function(){return"NULL"},camelcase:function(){return"Null"},empty:function(){return""}},defaultStyle:"lowercase"})}function ie(){if(w)return k;w=1;var e=z();return k=new e("tag:yaml.org,2002:bool",{kind:"scalar",resolve:function(e){if(null===e)return!1;var t=e.length;return 4===t&&("true"===e||"True"===e||"TRUE"===e)||5===t&&("false"===e||"False"===e||"FALSE"===e)},construct:function(e){return"true"===e||"True"===e||"TRUE"===e},predicate:function(e){return"[object Boolean]"===Object.prototype.toString.call(e)},represent:{lowercase:function(e){return e?"true":"false"},uppercase:function(e){return e?"TRUE":"FALSE"},camelcase:function(e){return e?"True":"False"}},defaultStyle:"lowercase"})}function oe(){if(C)return x;C=1;var e=V(),t=z();function n(e){return e>=48&&e<=57||e>=65&&e<=70||e>=97&&e<=102}function r(e){return e>=48&&e<=55}function i(e){return e>=48&&e<=57}function o(e){var t=e,n=1,r=t[0];if("-"!==r&&"+"!==r||("-"===r&&(n=-1),r=(t=t.slice(1))[0]),"0"===t)return 0;if("0"===r){if("b"===t[1])return n*parseInt(t.slice(2),2);if("x"===t[1])return n*parseInt(t.slice(2),16);if("o"===t[1])return n*parseInt(t.slice(2),8)}return n*parseInt(t,10)}return x=new t("tag:yaml.org,2002:int",{kind:"scalar",resolve:function(e){if(null===e)return!1;var t=e.length,a=0,l=!1;if(!t)return!1;var u=e[a];if("-"!==u&&"+"!==u||(u=e[++a]),"0"===u){if(a+1===t)return!0;if("b"===(u=e[++a])){for(a++;a<t;a++){if("0"!==(u=e[a])&&"1"!==u)return!1;l=!0}return l&&isFinite(o(e))}if("x"===u){for(a++;a<t;a++){if(!n(e.charCodeAt(a)))return!1;l=!0}return l&&isFinite(o(e))}if("o"===u){for(a++;a<t;a++){if(!r(e.charCodeAt(a)))return!1;l=!0}return l&&isFinite(o(e))}}for(;a<t;a++){if(!i(e.charCodeAt(a)))return!1;l=!0}return!!l&&isFinite(o(e))},construct:function(e){return o(e)},predicate:function(t){return"[object Number]"===Object.prototype.toString.call(t)&&t%1==0&&!e.isNegativeZero(t)},represent:{binary:function(e){return e>=0?"0b"+e.toString(2):"-0b"+e.toString(2).slice(1)},octal:function(e){return e>=0?"0o"+e.toString(8):"-0o"+e.toString(8).slice(1)},decimal:function(e){return e.toString(10)},hexadecimal:function(e){return e>=0?"0x"+e.toString(16).toUpperCase():"-0x"+e.toString(16).toUpperCase().slice(1)}},defaultStyle:"decimal",styleAliases:{binary:[2,"bin"],octal:[8,"oct"],decimal:[10,"dec"],hexadecimal:[16,"hex"]}})}function ae(){if(I)return S;I=1;var e=V(),t=z(),n=new RegExp("^(?:[-+]?(?:[0-9]+)(?:\\.[0-9]*)?(?:[eE][-+]?[0-9]+)?|\\.[0-9]+(?:[eE][-+]?[0-9]+)?|[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$"),r=new RegExp("^(?:[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");var i=/^[-+]?[0-9]+e/;return S=new t("tag:yaml.org,2002:float",{kind:"scalar",resolve:function(e){return null!==e&&(!!n.test(e)&&(!!isFinite(parseFloat(e,10))||r.test(e)))},construct:function(e){var t=e.toLowerCase(),n="-"===t[0]?-1:1;return"+-".indexOf(t[0])>=0&&(t=t.slice(1)),".inf"===t?1===n?Number.POSITIVE_INFINITY:Number.NEGATIVE_INFINITY:".nan"===t?NaN:n*parseFloat(t,10)},predicate:function(t){return"[object Number]"===Object.prototype.toString.call(t)&&(t%1!=0||e.isNegativeZero(t))},represent:function(t,n){if(isNaN(t))switch(n){case"lowercase":return".nan";case"uppercase":return".NAN";case"camelcase":return".NaN"}else if(Number.POSITIVE_INFINITY===t)switch(n){case"lowercase":return".inf";case"uppercase":return".INF";case"camelcase":return".Inf"}else if(Number.NEGATIVE_INFINITY===t)switch(n){case"lowercase":return"-.inf";case"uppercase":return"-.INF";case"camelcase":return"-.Inf"}else if(e.isNegativeZero(t))return"-0.0";var r=t.toString(10);return i.test(r)?r.replace("e",".e"):r},defaultStyle:"lowercase"})}function le(){return O?T:(O=1,T=ne().extend({implicit:[re(),ie(),oe(),ae()]}))}function ue(){return M?j:(M=1,j=le())}function ce(){if(E)return F;E=1;var e=z(),t=new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9])-([0-9][0-9])$"),n=new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9]?)-([0-9][0-9]?)(?:[Tt]|[ \\t]+)([0-9][0-9]?):([0-9][0-9]):([0-9][0-9])(?:\\.([0-9]*))?(?:[ \\t]*(Z|([-+])([0-9][0-9]?)(?::([0-9][0-9]))?))?$");return F=new e("tag:yaml.org,2002:timestamp",{kind:"scalar",resolve:function(e){return null!==e&&(null!==t.exec(e)||null!==n.exec(e))},construct:function(e){var r=0,i=null,o=t.exec(e);if(null===o&&(o=n.exec(e)),null===o)throw new Error("Date resolve error");var a=+o[1],l=+o[2]-1,u=+o[3];if(!o[4])return new Date(Date.UTC(a,l,u));var c=+o[4],s=+o[5],p=+o[6];if(o[7]){for(r=o[7].slice(0,3);r.length<3;)r+="0";r=+r}o[9]&&(i=6e4*(60*+o[10]+ +(o[11]||0)),"-"===o[9]&&(i=-i));var f=new Date(Date.UTC(a,l,u,c,s,p,r));return i&&f.setTime(f.getTime()-i),f},instanceOf:Date,represent:function(e){return e.toISOString()}})}function se(){if(L)return N;L=1;var e=z();return N=new e("tag:yaml.org,2002:merge",{kind:"scalar",resolve:function(e){return"<<"===e||null===e}})}function pe(){if(D)return _;D=1;var e=z(),t="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=\n\r";return _=new e("tag:yaml.org,2002:binary",{kind:"scalar",resolve:function(e){if(null===e)return!1;for(var n=0,r=e.length,i=t,o=0;o<r;o++){var a=i.indexOf(e.charAt(o));if(!(a>64)){if(a<0)return!1;n+=6}}return n%8==0},construct:function(e){for(var n=e.replace(/[\r\n=]/g,""),r=n.length,i=t,o=0,a=[],l=0;l<r;l++)l%4==0&&l&&(a.push(o>>16&255),a.push(o>>8&255),a.push(255&o)),o=o<<6|i.indexOf(n.charAt(l));var u=r%4*6;return 0===u?(a.push(o>>16&255),a.push(o>>8&255),a.push(255&o)):18===u?(a.push(o>>10&255),a.push(o>>2&255)):12===u&&a.push(o>>4&255),new Uint8Array(a)},predicate:function(e){return"[object Uint8Array]"===Object.prototype.toString.call(e)},represent:function(e){for(var n="",r=0,i=e.length,o=t,a=0;a<i;a++)a%3==0&&a&&(n+=o[r>>18&63],n+=o[r>>12&63],n+=o[r>>6&63],n+=o[63&r]),r=(r<<8)+e[a];var l=i%3;return 0===l?(n+=o[r>>18&63],n+=o[r>>12&63],n+=o[r>>6&63],n+=o[63&r]):2===l?(n+=o[r>>10&63],n+=o[r>>4&63],n+=o[r<<2&63],n+=o[64]):1===l&&(n+=o[r>>2&63],n+=o[r<<4&63],n+=o[64],n+=o[64]),n}})}function fe(){if(q)return U;q=1;var e=z(),t=Object.prototype.hasOwnProperty,n=Object.prototype.toString;return U=new e("tag:yaml.org,2002:omap",{kind:"sequence",resolve:function(e){if(null===e)return!0;for(var r={},i=e,o=0,a=i.length;o<a;o+=1){var l=i[o],u=!1;if("[object Object]"!==n.call(l))return!1;var c=void 0;for(c in l)if(t.call(l,c)){if(u)return!1;u=!0}if(!u)return!1;if(t.call(r,c))return!1;Object.defineProperty(r,c,{value:!0})}return!0},construct:function(e){return null!==e?e:[]}})}function de(){if(K)return Y;K=1;var e=z(),t=Object.prototype.toString;return Y=new e("tag:yaml.org,2002:pairs",{kind:"sequence",resolve:function(e){if(null===e)return!0;for(var n=e,r=new Array(n.length),i=0,o=n.length;i<o;i+=1){var a=n[i];if("[object Object]"!==t.call(a))return!1;var l=Object.keys(a);if(1!==l.length)return!1;r[i]=[l[0],a[l[0]]]}return!0},construct:function(e){if(null===e)return[];for(var t=e,n=new Array(t.length),r=0,i=t.length;r<i;r+=1){var o=t[r],a=Object.keys(o);n[r]=[a[0],o[a[0]]]}return n}})}function he(){if(H)return R;H=1;var e=z(),t=Object.prototype.hasOwnProperty;return R=new e("tag:yaml.org,2002:set",{kind:"mapping",resolve:function(e){if(null===e)return!0;var n=e;for(var r in n)if(t.call(n,r)&&null!==n[r])return!1;return!0},construct:function(e){return null!==e?e:{}}})}function me(){return B?P:(B=1,P=ue().extend({implicit:[ce(),se()],explicit:[pe(),fe(),de(),he()]}))}function ge(){if(W)return G;function e(t){return(e="function"==typeof Symbol&&"symbol"==typeof Symbol.iterator?function(e){return typeof e}:function(e){return e&&"function"==typeof Symbol&&e.constructor===Symbol&&e!==Symbol.prototype?"symbol":typeof e})(t)}W=1;var t=V(),n=J(),r=function(){if(a)return o;a=1;var e=V();function t(e,t,n,r,i){var o="",a="",l=Math.floor(i/2)-1;return r-t>l&&(t=r-l+(o=" ... ").length),n-r>l&&(n=r+l-(a=" ...").length),{str:o+e.slice(t,n).replace(/\t/g,"→")+a,pos:r-t+o.length}}function n(t,n){return e.repeat(" ",n-t.length)+t}return o=function(r,i){if(i=Object.create(i||null),!r.buffer)return null;i.maxLength||(i.maxLength=79),"number"!=typeof i.indent&&(i.indent=1),"number"!=typeof i.linesBefore&&(i.linesBefore=3),"number"!=typeof i.linesAfter&&(i.linesAfter=2);for(var o,a=/\r?\n|\r|\0/g,l=[0],u=[],c=-1;o=a.exec(r.buffer);)u.push(o.index),l.push(o.index+o[0].length),r.position<=o.index&&c<0&&(c=l.length-2);c<0&&(c=l.length-1);for(var s="",p=Math.min(r.line+i.linesAfter,u.length).toString().length,f=i.maxLength-(i.indent+p+3),d=1;d<=i.linesBefore&&!(c-d<0);d++){var h=t(r.buffer,l[c-d],u[c-d],r.position-(l[c]-l[c-d]),f);s=e.repeat(" ",i.indent)+n((r.line-d+1).toString(),p)+" | "+h.str+"\n"+s}var m=t(r.buffer,l[c],u[c],r.position,f);s+=e.repeat(" ",i.indent)+n((r.line+1).toString(),p)+" | "+m.str+"\n",s+=e.repeat("-",i.indent+p+3+m.pos)+"^\n";for(var g=1;g<=i.linesAfter&&!(c+g>=u.length);g++){var y=t(r.buffer,l[c+g],u[c+g],r.position-(l[c]-l[c+g]),f);s+=e.repeat(" ",i.indent)+n((r.line+g+1).toString(),p)+" | "+y.str+"\n"}return s.replace(/\n$/,"")}}(),i=me(),l=Object.prototype.hasOwnProperty,u=/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/,c=/[\x85\u2028\u2029]/,s=/[,\[\]{}]/,p=/^(?:!|!!|![0-9A-Za-z-]+!)$/,f=/^(?:!|[^,\[\]{}])(?:%[0-9a-f]{2}|[0-9a-z\-#;/?:@&=+$,_.!~*'()\[\]])*$/i;function d(e){return Object.prototype.toString.call(e)}function h(e){return 10===e||13===e}function m(e){return 9===e||32===e}function g(e){return 9===e||32===e||10===e||13===e}function y(e){return 44===e||91===e||93===e||123===e||125===e}function v(e){if(e>=48&&e<=57)return e-48;var t=32|e;return t>=97&&t<=102?t-97+10:-1}function b(e){return 120===e?2:117===e?4:85===e?8:0}function A(e){return e>=48&&e<=57?e-48:-1}function k(e){switch(e){case 48:return"\0";case 97:return"";case 98:return"\b";case 116:case 9:return"\t";case 110:return"\n";case 118:return"\v";case 102:return"\f";case 114:return"\r";case 101:return"";case 32:return" ";case 34:return'"';case 47:return"/";case 92:return"\\";case 78:return"";case 95:return" ";case 76:return"\u2028";case 80:return"\u2029";default:return""}}function w(e){return e<=65535?String.fromCharCode(e):String.fromCharCode(55296+(e-65536>>10),56320+(e-65536&1023))}function x(e,t,n){"__proto__"===t?Object.defineProperty(e,t,{configurable:!0,enumerable:!0,writable:!0,value:n}):e[t]=n}for(var C=new Array(256),S=new Array(256),I=0;I<256;I++)C[I]=k(I)?1:0,S[I]=k(I);function T(e,t){this.input=e,this.filename=t.filename||null,this.schema=t.schema||i,this.onWarning=t.onWarning||null,this.legacy=t.legacy||!1,this.json=t.json||!1,this.listener=t.listener||null,this.maxDepth="number"==typeof t.maxDepth?t.maxDepth:100,this.maxTotalMergeKeys="number"==typeof t.maxTotalMergeKeys?t.maxTotalMergeKeys:1e4,this.implicitTypes=this.schema.compiledImplicit,this.typeMap=this.schema.compiledTypeMap,this.length=e.length,this.position=0,this.line=0,this.lineStart=0,this.lineIndent=0,this.depth=0,this.totalMergeKeys=0,this.firstTabInLine=-1,this.documents=[],this.anchorMapTransactions=[]}function O(e,t){var i={name:e.filename,buffer:e.input.slice(0,-1),position:e.position,line:e.line,column:e.position-e.lineStart};return i.snippet=r(i),new n(t,i)}function j(e,t){throw O(e,t)}function M(e,t){e.onWarning&&e.onWarning.call(null,O(e,t))}function F(e,t,n){var r=e.anchorMapTransactions;if(0!==r.length){var i=r[r.length-1];l.call(i,t)||(i[t]={existed:l.call(e.anchorMap,t),value:e.anchorMap[t]})}e.anchorMap[t]=n}function E(e){return{position:e.position,line:e.line,lineStart:e.lineStart,lineIndent:e.lineIndent,firstTabInLine:e.firstTabInLine,tag:e.tag,anchor:e.anchor,kind:e.kind,result:e.result}}function N(e,t){e.position=t.position,e.line=t.line,e.lineStart=t.lineStart,e.lineIndent=t.lineIndent,e.firstTabInLine=t.firstTabInLine,e.tag=t.tag,e.anchor=t.anchor,e.kind=t.kind,e.result=t.result}var L={YAML:function(e,t,n){null!==e.version&&j(e,"duplication of %YAML directive"),1!==n.length&&j(e,"YAML directive accepts exactly one argument");var r=/^([0-9]+)\.([0-9]+)$/.exec(n[0]);null===r&&j(e,"ill-formed argument of the YAML directive");var i=parseInt(r[1],10),o=parseInt(r[2],10);1!==i&&j(e,"unacceptable YAML version of the document"),e.version=n[0],e.checkLineBreaks=o<2,1!==o&&2!==o&&M(e,"unsupported YAML version of the document")},TAG:function(e,t,n){var r;2!==n.length&&j(e,"TAG directive accepts exactly two arguments");var i=n[0];r=n[1],p.test(i)||j(e,"ill-formed tag handle (first argument) of the TAG directive"),l.call(e.tagMap,i)&&j(e,'there is a previously declared suffix for "'+i+'" tag handle'),f.test(r)||j(e,"ill-formed tag prefix (second argument) of the TAG directive");try{r=decodeURIComponent(r)}catch(t){j(e,"tag prefix is malformed: "+r)}e.tagMap[i]=r}};function _(e,t,n,r){if(t<n){var i=e.input.slice(t,n);if(r)for(var o=0,a=i.length;o<a;o+=1){var l=i.charCodeAt(o);9===l||l>=32&&l<=1114111||j(e,"expected valid JSON character")}else u.test(i)&&j(e,"the stream contains non-printable characters");e.result+=i}}function D(e){e.totalMergeKeys++,-1!==e.maxTotalMergeKeys&&e.totalMergeKeys>e.maxTotalMergeKeys&&j(e,"merge keys exceeded maxTotalMergeKeys ("+e.maxTotalMergeKeys+")")}function U(e,n,r,i){t.isObject(r)||j(e,"cannot merge mappings; the provided source object is unacceptable"),D(e);for(var o=Object.keys(r),a=0,u=o.length;a<u;a+=1){var c=o[a];D(e),l.call(n,c)||(x(n,c,r[c]),i[c]=!0)}}function q(t,n,r,i,o,a,u,c,s){if(Array.isArray(o))for(var p=0,f=(o=Array.prototype.slice.call(o)).length;p<f;p+=1)Array.isArray(o[p])&&j(t,"nested arrays are not supported inside keys"),"object"===e(o)&&"[object Object]"===d(o[p])&&(o[p]="[object Object]");if("object"===e(o)&&"[object Object]"===d(o)&&(o="[object Object]"),o=String(o),null===n&&(n={}),"tag:yaml.org,2002:merge"===i)if(Array.isArray(a)){a.length>100&&j(t,"abnormal merge sequence size");for(var h=0,m=a.length;h<m;h+=1)U(t,n,a[h],r)}else U(t,n,a,r);else t.json||l.call(r,o)||!l.call(n,o)||(t.line=u||t.line,t.lineStart=c||t.lineStart,t.position=s||t.position,j(t,"duplicated mapping key")),x(n,o,a),delete r[o];return n}function Y(e){var t=e.input.charCodeAt(e.position);10===t?e.position++:13===t?(e.position++,10===e.input.charCodeAt(e.position)&&e.position++):j(e,"a line break is expected"),e.line+=1,e.lineStart=e.position,e.firstTabInLine=-1}function K(e,t,n){for(var r=0,i=e.input.charCodeAt(e.position);0!==i;){for(;m(i);)9===i&&-1===e.firstTabInLine&&(e.firstTabInLine=e.position),i=e.input.charCodeAt(++e.position);if(t&&35===i)do{i=e.input.charCodeAt(++e.position)}while(10!==i&&13!==i&&0!==i);if(!h(i))break;for(Y(e),i=e.input.charCodeAt(e.position),r++,e.lineIndent=0;32===i;)e.lineIndent++,i=e.input.charCodeAt(++e.position)}return-1!==n&&0!==r&&e.lineIndent<n&&M(e,"deficient indentation"),r}function R(e){var t=e.position,n=e.input.charCodeAt(t);return!(45!==n&&46!==n||n!==e.input.charCodeAt(t+1)||n!==e.input.charCodeAt(t+2)||(t+=3,0!==(n=e.input.charCodeAt(t))&&!g(n)))}function H(e,n){1===n?e.result+=" ":n>1&&(e.result+=t.repeat("\n",n-1))}function P(e,t){var n=e.tag,r=e.anchor,i=[],o=!1;if(-1!==e.firstTabInLine)return!1;null!==e.anchor&&F(e,e.anchor,i);for(var a=e.input.charCodeAt(e.position);0!==a&&(-1!==e.firstTabInLine&&(e.position=e.firstTabInLine,j(e,"tab characters must not be used in indentation")),45===a);){if(!g(e.input.charCodeAt(e.position+1)))break;if(o=!0,e.position++,K(e,!0,-1)&&e.lineIndent<=t)i.push(null),a=e.input.charCodeAt(e.position);else{var l=e.line;if(Q(e,t,3,!1,!0),i.push(e.result),K(e,!0,-1),a=e.input.charCodeAt(e.position),(e.line===l||e.lineIndent>t)&&0!==a)j(e,"bad indentation of a sequence entry");else if(e.lineIndent<t)break}}return!!o&&(e.tag=n,e.anchor=r,e.kind="sequence",e.result=i,!0)}function B(e,t,n){var r,i,o,a,l=e.tag,u=e.anchor,c={},s=Object.create(null),p=null,f=null,d=null,h=!1,y=!1;if(-1!==e.firstTabInLine)return!1;null!==e.anchor&&F(e,e.anchor,c);for(var v=e.input.charCodeAt(e.position);0!==v;){h||-1===e.firstTabInLine||(e.position=e.firstTabInLine,j(e,"tab characters must not be used in indentation"));var b=e.input.charCodeAt(e.position+1),A=e.line;if(63!==v&&58!==v||!g(b)){if(i=e.line,o=e.lineStart,a=e.position,!Q(e,n,2,!1,!0))break;if(e.line===A){for(v=e.input.charCodeAt(e.position);m(v);)v=e.input.charCodeAt(++e.position);if(58===v)g(v=e.input.charCodeAt(++e.position))||j(e,"a whitespace character is expected after the key-value separator within a block mapping"),h&&(q(e,c,s,p,f,null,i,o,a),p=f=d=null),y=!0,h=!1,r=!1,p=e.tag,f=e.result;else{if(!y)return e.tag=l,e.anchor=u,!0;j(e,"can not read an implicit mapping pair; a colon is missed")}}else{if(!y)return e.tag=l,e.anchor=u,!0;j(e,"can not read a block mapping entry; a multiline key may not be an implicit key")}}else 63===v?(h&&(q(e,c,s,p,f,null,i,o,a),p=f=d=null),y=!0,h=!0,r=!0):h?(h=!1,r=!0):j(e,"incomplete explicit mapping pair; a key node is missed; or followed by a non-tabulated empty line"),e.position+=1,v=b;if((e.line===A||e.lineIndent>t)&&(h&&(i=e.line,o=e.lineStart,a=e.position),Q(e,t,4,!0,r)&&(h?f=e.result:d=e.result),h||(q(e,c,s,p,f,d,i,o,a),p=f=d=null),K(e,!0,-1),v=e.input.charCodeAt(e.position)),(e.line===A||e.lineIndent>t)&&0!==v)j(e,"bad indentation of a mapping entry");else if(e.lineIndent<t)break}return h&&q(e,c,s,p,f,null,i,o,a),y&&(e.tag=l,e.anchor=u,e.kind="mapping",e.result=c),y}function $(e){var t,n,r=!1,i=!1,o=e.input.charCodeAt(e.position);if(33!==o)return!1;null!==e.tag&&j(e,"duplication of a tag property"),60===(o=e.input.charCodeAt(++e.position))?(r=!0,o=e.input.charCodeAt(++e.position)):33===o?(i=!0,t="!!",o=e.input.charCodeAt(++e.position)):t="!";var a=e.position;if(r){do{o=e.input.charCodeAt(++e.position)}while(0!==o&&62!==o);e.position<e.length?(n=e.input.slice(a,e.position),o=e.input.charCodeAt(++e.position)):j(e,"unexpected end of the stream within a verbatim tag")}else{for(;0!==o&&!g(o);)33===o&&(i?j(e,"tag suffix cannot contain exclamation marks"):(t=e.input.slice(a-1,e.position+1),p.test(t)||j(e,"named tag handle cannot contain such characters"),i=!0,a=e.position+1)),o=e.input.charCodeAt(++e.position);n=e.input.slice(a,e.position),s.test(n)&&j(e,"tag suffix cannot contain flow indicator characters")}n&&!f.test(n)&&j(e,"tag name cannot contain such characters: "+n);try{n=decodeURIComponent(n)}catch(t){j(e,"tag name is malformed: "+n)}return r?e.tag=n:l.call(e.tagMap,t)?e.tag=e.tagMap[t]+n:"!"===t?e.tag="!"+n:"!!"===t?e.tag="tag:yaml.org,2002:"+n:j(e,'undeclared tag handle "'+t+'"'),!0}function Z(e){var t=e.input.charCodeAt(e.position);if(38!==t)return!1;null!==e.anchor&&j(e,"duplication of an anchor property"),t=e.input.charCodeAt(++e.position);for(var n=e.position;0!==t&&!g(t)&&!y(t);)t=e.input.charCodeAt(++e.position);return e.position===n&&j(e,"name of an anchor node must contain at least one character"),e.anchor=e.input.slice(n,e.position),!0}function z(e,t,n,r){var i=E(e);return function(e){e.anchorMapTransactions.push(Object.create(null))}(e),N(e,t),e.tag=null,e.anchor=null,e.kind=null,e.result=null,B(e,n,r)&&"mapping"===e.kind?(function(e){var t=e.anchorMapTransactions.pop(),n=e.anchorMapTransactions;if(0!==n.length)for(var r=n[n.length-1],i=Object.keys(t),o=0,a=i.length;o<a;o+=1){var u=i[o];l.call(r,u)||(r[u]=t[u])}}(e),!0):(function(e){for(var t=e.anchorMapTransactions.pop(),n=Object.keys(t),r=n.length-1;r>=0;r-=1){var i=t[n[r]];i.existed?e.anchorMap[n[r]]=i.value:delete e.anchorMap[n[r]]}}(e),N(e,i),!1)}function Q(e,n,r,i,o){var a,u,c,s,p,f=1,d=!1,k=!1,x=null;e.depth>=e.maxDepth&&j(e,"nesting exceeded maxDepth ("+e.maxDepth+")"),e.depth+=1,null!==e.listener&&e.listener("open",e),e.tag=null,e.anchor=null,e.kind=null,e.result=null;var I=a=u=4===r||3===r;if(i&&K(e,!0,-1)&&(d=!0,e.lineIndent>n?f=1:e.lineIndent===n?f=0:e.lineIndent<n&&(f=-1)),1===f)for(;;){var T=e.input.charCodeAt(e.position),O=E(e);if(d&&(33===T&&null!==e.tag||38===T&&null!==e.anchor))break;if(!$(e)&&!Z(e))break;null===x&&(x=O),K(e,!0,-1)?(d=!0,u=I,e.lineIndent>n?f=1:e.lineIndent===n?f=0:e.lineIndent<n&&(f=-1)):u=!1}if(u&&(u=d||o),1===f||4===r)if(s=1===r||2===r?n:n+1,p=e.position-e.lineStart,1===f)if(u&&(P(e,p)||B(e,p,s))||function(e,t){var n,r,i,o,a,l,u,c,s,p,f,d=!0,h=e.tag,m=e.anchor,y=Object.create(null),v=e.input.charCodeAt(e.position);if(91===v)a=93,c=!1,o=[];else{if(123!==v)return!1;a=125,c=!0,o={}}for(null!==e.anchor&&F(e,e.anchor,o),v=e.input.charCodeAt(++e.position);0!==v;){if(K(e,!0,t),(v=e.input.charCodeAt(e.position))===a)return e.position++,e.tag=h,e.anchor=m,e.kind=c?"mapping":"sequence",e.result=o,!0;d?44===v&&j(e,"expected the node content, but found ','"):j(e,"missed comma between flow collection entries"),f=null,l=u=!1,63===v&&g(e.input.charCodeAt(e.position+1))&&(l=u=!0,e.position++,K(e,!0,t)),n=e.line,r=e.lineStart,i=e.position,Q(e,t,1,!1,!0),p=e.tag,s=e.result,K(e,!0,t),v=e.input.charCodeAt(e.position),!u&&e.line!==n||58!==v||(l=!0,v=e.input.charCodeAt(++e.position),K(e,!0,t),Q(e,t,1,!1,!0),f=e.result),c?q(e,o,y,p,s,f,n,r,i):l?o.push(q(e,null,y,p,s,f,n,r,i)):o.push(s),K(e,!0,t),44===(v=e.input.charCodeAt(e.position))?(d=!0,v=e.input.charCodeAt(++e.position)):d=!1}j(e,"unexpected end of the stream within a flow collection")}(e,s))k=!0;else{var M=e.input.charCodeAt(e.position);null!==x&&I&&!u&&124!==M&&62!==M&&z(e,x,x.position-x.lineStart,s)||a&&function(e,n){var r,i,o=1,a=!1,l=!1,u=n,c=0,s=!1,p=e.input.charCodeAt(e.position);if(124===p)r=!1;else{if(62!==p)return!1;r=!0}for(e.kind="scalar",e.result="";0!==p;)if(43===(p=e.input.charCodeAt(++e.position))||45===p)1===o?o=43===p?3:2:j(e,"repeat of a chomping mode identifier");else{if(!((i=A(p))>=0))break;0===i?j(e,"bad explicit indentation width of a block scalar; it cannot be less than one"):l?j(e,"repeat of an indentation width identifier"):(u=n+i-1,l=!0)}if(m(p)){do{p=e.input.charCodeAt(++e.position)}while(m(p));if(35===p)do{p=e.input.charCodeAt(++e.position)}while(!h(p)&&0!==p)}for(;0!==p;){for(Y(e),e.lineIndent=0,p=e.input.charCodeAt(e.position);(!l||e.lineIndent<u)&&32===p;)e.lineIndent++,p=e.input.charCodeAt(++e.position);if(!l&&e.lineIndent>u&&(u=e.lineIndent),h(p))c++;else{if(l||0!==u||j(e,"missing indentation for block scalar"),e.lineIndent<u){3===o?e.result+=t.repeat("\n",a?1+c:c):1===o&&a&&(e.result+="\n");break}r?m(p)?(s=!0,e.result+=t.repeat("\n",a?1+c:c)):s?(s=!1,e.result+=t.repeat("\n",c+1)):0===c?a&&(e.result+=" "):e.result+=t.repeat("\n",c):e.result+=t.repeat("\n",a?1+c:c),a=!0,l=!0,c=0;for(var f=e.position;!h(p)&&0!==p;)p=e.input.charCodeAt(++e.position);_(e,f,e.position,!1)}}return!0}(e,s)||function(e,t){var n,r,i=e.input.charCodeAt(e.position);if(39!==i)return!1;for(e.kind="scalar",e.result="",e.position++,n=r=e.position;0!==(i=e.input.charCodeAt(e.position));)if(39===i){if(_(e,n,e.position,!0),39!==(i=e.input.charCodeAt(++e.position)))return!0;n=e.position,e.position++,r=e.position}else h(i)?(_(e,n,r,!0),H(e,K(e,!1,t)),n=r=e.position):e.position===e.lineStart&&R(e)?j(e,"unexpected end of the document within a single quoted scalar"):(e.position++,m(i)||(r=e.position));j(e,"unexpected end of the stream within a single quoted scalar")}(e,s)||function(e,t){var n,r,i,o=e.input.charCodeAt(e.position);if(34!==o)return!1;for(e.kind="scalar",e.result="",e.position++,n=r=e.position;0!==(o=e.input.charCodeAt(e.position));){if(34===o)return _(e,n,e.position,!0),e.position++,!0;if(92===o){if(_(e,n,e.position,!0),h(o=e.input.charCodeAt(++e.position)))K(e,!1,t);else if(o<256&&C[o])e.result+=S[o],e.position++;else if((i=b(o))>0){for(var a=i,l=0;a>0;a--)(i=v(o=e.input.charCodeAt(++e.position)))>=0?l=(l<<4)+i:j(e,"expected hexadecimal character");e.result+=w(l),e.position++}else j(e,"unknown escape sequence");n=r=e.position}else h(o)?(_(e,n,r,!0),H(e,K(e,!1,t)),n=r=e.position):e.position===e.lineStart&&R(e)?j(e,"unexpected end of the document within a double quoted scalar"):(e.position++,m(o)||(r=e.position))}j(e,"unexpected end of the stream within a double quoted scalar")}(e,s)?k=!0:!function(e){var t=e.input.charCodeAt(e.position);if(42!==t)return!1;t=e.input.charCodeAt(++e.position);for(var n=e.position;0!==t&&!g(t)&&!y(t);)t=e.input.charCodeAt(++e.position);e.position===n&&j(e,"name of an alias node must contain at least one character");var r=e.input.slice(n,e.position);return l.call(e.anchorMap,r)||j(e,'unidentified alias "'+r+'"'),e.result=e.anchorMap[r],K(e,!0,-1),!0}(e)?function(e,t,n){var r,i,o,a,l,u,c=e.kind,s=e.result,p=e.input.charCodeAt(e.position);if(g(p)||y(p)||35===p||38===p||42===p||33===p||124===p||62===p||39===p||34===p||37===p||64===p||96===p)return!1;if(63===p||45===p){var f=e.input.charCodeAt(e.position+1);if(g(f)||n&&y(f))return!1}for(e.kind="scalar",e.result="",r=i=e.position,o=!1;0!==p;){if(58===p){var d=e.input.charCodeAt(e.position+1);if(g(d)||n&&y(d))break}else if(35===p){if(g(e.input.charCodeAt(e.position-1)))break}else{if(e.position===e.lineStart&&R(e)||n&&y(p))break;if(h(p)){if(a=e.line,l=e.lineStart,u=e.lineIndent,K(e,!1,-1),e.lineIndent>=t){o=!0,p=e.input.charCodeAt(e.position);continue}e.position=i,e.line=a,e.lineStart=l,e.lineIndent=u;break}}o&&(_(e,r,i,!1),H(e,e.line-a),r=i=e.position,o=!1),m(p)||(i=e.position+1),p=e.input.charCodeAt(++e.position)}return _(e,r,i,!1),!!e.result||(e.kind=c,e.result=s,!1)}(e,s,1===r)&&(k=!0,null===e.tag&&(e.tag="?")):(k=!0,null===e.tag&&null===e.anchor||j(e,"alias node should not have any properties")),null!==e.anchor&&F(e,e.anchor,e.result)}else 0===f&&(k=u&&P(e,p));if(null===e.tag)null!==e.anchor&&F(e,e.anchor,e.result);else if("?"===e.tag){null!==e.result&&"scalar"!==e.kind&&j(e,'unacceptable node kind for !<?> tag; it should be "scalar", not "'+e.kind+'"');for(var N=0,L=e.implicitTypes.length;N<L;N+=1)if((c=e.implicitTypes[N]).resolve(e.result)){e.result=c.construct(e.result),e.tag=c.tag,null!==e.anchor&&F(e,e.anchor,e.result);break}}else if("!"!==e.tag){if(l.call(e.typeMap[e.kind||"fallback"],e.tag))c=e.typeMap[e.kind||"fallback"][e.tag];else{c=null;for(var D=e.typeMap.multi[e.kind||"fallback"],U=0,W=D.length;U<W;U+=1)if(e.tag.slice(0,D[U].tag.length)===D[U].tag){c=D[U];break}}c||j(e,"unknown tag !<"+e.tag+">"),null!==e.result&&c.kind!==e.kind&&j(e,"unacceptable node kind for !<"+e.tag+'> tag; it should be "'+c.kind+'", not "'+e.kind+'"'),c.resolve(e.result,e.tag)?(e.result=c.construct(e.result,e.tag),null!==e.anchor&&F(e,e.anchor,e.result)):j(e,"cannot resolve a node with !<"+e.tag+"> explicit tag")}return null!==e.listener&&e.listener("close",e),e.depth-=1,null!==e.tag||null!==e.anchor||k}function X(e){var t,n=e.position,r=!1;for(e.version=null,e.checkLineBreaks=e.legacy,e.tagMap=Object.create(null),e.anchorMap=Object.create(null);0!==(t=e.input.charCodeAt(e.position))&&(K(e,!0,-1),t=e.input.charCodeAt(e.position),!(e.lineIndent>0||37!==t));){r=!0,t=e.input.charCodeAt(++e.position);for(var i=e.position;0!==t&&!g(t);)t=e.input.charCodeAt(++e.position);var o=e.input.slice(i,e.position),a=[];for(o.length<1&&j(e,"directive name must not be less than one character in length");0!==t;){for(;m(t);)t=e.input.charCodeAt(++e.position);if(35===t){do{t=e.input.charCodeAt(++e.position)}while(0!==t&&!h(t));break}if(h(t))break;for(i=e.position;0!==t&&!g(t);)t=e.input.charCodeAt(++e.position);a.push(e.input.slice(i,e.position))}0!==t&&Y(e),l.call(L,o)?L[o](e,o,a):M(e,'unknown document directive "'+o+'"')}K(e,!0,-1),0===e.lineIndent&&45===e.input.charCodeAt(e.position)&&45===e.input.charCodeAt(e.position+1)&&45===e.input.charCodeAt(e.position+2)?(e.position+=3,K(e,!0,-1)):r&&j(e,"directives end mark is expected"),Q(e,e.lineIndent-1,4,!1,!0),K(e,!0,-1),e.checkLineBreaks&&c.test(e.input.slice(n,e.position))&&M(e,"non-ASCII line breaks are interpreted as content"),e.documents.push(e.result),e.position===e.lineStart&&R(e)?46===e.input.charCodeAt(e.position)&&(e.position+=3,K(e,!0,-1)):e.position<e.length-1&&j(e,"end of the stream or a document separator is expected")}function ee(e,t){t=t||{},0!==(e=String(e)).length&&(10!==e.charCodeAt(e.length-1)&&13!==e.charCodeAt(e.length-1)&&(e+="\n"),65279===e.charCodeAt(0)&&(e=e.slice(1)));var n=new T(e,t),r=e.indexOf("\0");for(-1!==r&&(n.position=r,j(n,"null byte is not allowed in input")),n.input+="\0";32===n.input.charCodeAt(n.position);)n.lineIndent+=1,n.position+=1;for(;n.position<n.length-1;)X(n);return n.documents}return G.loadAll=function(t,n,r){null!==n&&"object"===e(n)&&void 0===r&&(r=n,n=null);var i=ee(t,r);if("function"!=typeof n)return i;for(var o=0,a=i.length;o<a;o+=1)n(i[o])},G.load=function(e,t){var r=ee(e,t);if(0!==r.length){if(1===r.length)return r[0];throw new n("expected a single document in the stream, but found more")}},G}var ye,ve,be={};function Ae(){if(ye)return be;function e(t){return(e="function"==typeof Symbol&&"symbol"==typeof Symbol.iterator?function(e){return typeof e}:function(e){return e&&"function"==typeof Symbol&&e.constructor===Symbol&&e!==Symbol.prototype?"symbol":typeof e})(t)}ye=1;var t=V(),n=J(),r=me(),i=Object.prototype.toString,o=Object.prototype.hasOwnProperty,a=65279,l={0:"\\0",7:"\\a",8:"\\b",9:"\\t",10:"\\n",11:"\\v",12:"\\f",13:"\\r",27:"\\e",34:'\\"',92:"\\\\",133:"\\N",160:"\\_",8232:"\\L",8233:"\\P"},u=["y","Y","yes","Yes","YES","on","On","ON","n","N","no","No","NO","off","Off","OFF"],c=/^[-+]?[0-9_]+(?::[0-9_]+)+(?:\.[0-9_]*)?$/;function s(e){var r,i,o=e.toString(16).toUpperCase();if(e<=255)r="x",i=2;else if(e<=65535)r="u",i=4;else{if(!(e<=4294967295))throw new n("code point within a string may not be greater than 0xFFFFFFFF");r="U",i=8}return"\\"+r+t.repeat("0",i-o.length)+o}function p(e){this.schema=e.schema||r,this.indent=Math.max(1,e.indent||2),this.noArrayIndent=e.noArrayIndent||!1,this.skipInvalid=e.skipInvalid||!1,this.flowLevel=t.isNothing(e.flowLevel)?-1:e.flowLevel,this.styleMap=function(e,t){if(null===t)return{};for(var n={},r=Object.keys(t),i=0,a=r.length;i<a;i+=1){var l=r[i],u=String(t[l]);"!!"===l.slice(0,2)&&(l="tag:yaml.org,2002:"+l.slice(2));var c=e.compiledTypeMap.fallback[l];c&&o.call(c.styleAliases,u)&&(u=c.styleAliases[u]),n[l]=u}return n}(this.schema,e.styles||null),this.sortKeys=e.sortKeys||!1,this.lineWidth=e.lineWidth||80,this.noRefs=e.noRefs||!1,this.noCompatMode=e.noCompatMode||!1,this.condenseFlow=e.condenseFlow||!1,this.quotingType='"'===e.quotingType?2:1,this.forceQuotes=e.forceQuotes||!1,this.replacer="function"==typeof e.replacer?e.replacer:null,this.implicitTypes=this.schema.compiledImplicit,this.explicitTypes=this.schema.compiledExplicit,this.tag=null,this.result="",this.duplicates=[],this.usedDuplicates=null}function f(e,n){for(var r=t.repeat(" ",n),i=0,o="",a=e.length;i<a;){var l=void 0,u=e.indexOf("\n",i);-1===u?(l=e.slice(i),i=a):(l=e.slice(i,u+1),i=u+1),l.length&&"\n"!==l&&(o+=r),o+=l}return o}function d(e,n){return"\n"+t.repeat(" ",e.indent*n)}function h(e){return 32===e||9===e}function m(e){return e>=32&&e<=126||e>=161&&e<=55295&&8232!==e&&8233!==e||e>=57344&&e<=65533&&e!==a||e>=65536&&e<=1114111}function g(e){return m(e)&&e!==a&&13!==e&&10!==e}function y(e,t,n){var r=g(e),i=r&&!h(e);return(n?r:r&&44!==e&&91!==e&&93!==e&&123!==e&&125!==e)&&35!==e&&!(58===t&&!i)||g(t)&&!h(t)&&35===e||58===t&&i}function v(e,t){var n,r=e.charCodeAt(t);return r>=55296&&r<=56319&&t+1<e.length&&(n=e.charCodeAt(t+1))>=56320&&n<=57343?1024*(r-55296)+n-56320+65536:r}function b(e){return/^\n* /.test(e)}function A(e,t,n,r,i,o,l,u){var c,s,p=0,f=null,d=!1,g=!1,A=-1!==r,k=-1,w=m(s=v(e,0))&&s!==a&&!h(s)&&45!==s&&63!==s&&58!==s&&44!==s&&91!==s&&93!==s&&123!==s&&125!==s&&35!==s&&38!==s&&42!==s&&33!==s&&124!==s&&61!==s&&62!==s&&39!==s&&34!==s&&37!==s&&64!==s&&96!==s&&function(e){return!h(e)&&58!==e}(v(e,e.length-1));if(t||l)for(c=0;c<e.length;p>=65536?c+=2:c++){if(!m(p=v(e,c)))return 5;w=w&&y(p,f,u),f=p}else{for(c=0;c<e.length;p>=65536?c+=2:c++){if(10===(p=v(e,c)))d=!0,A&&(g=g||c-k-1>r&&" "!==e[k+1],k=c);else if(!m(p))return 5;w=w&&y(p,f,u),f=p}g=g||A&&c-k-1>r&&" "!==e[k+1]}return d||g?n>9&&b(e)?5:l?2===o?5:2:g?4:3:!w||l||i(e)?2===o?5:2:1}function k(e,t,r,i,o){e.dump=function(){if(0===t.length)return 2===e.quotingType?'""':"''";if(!e.noCompatMode&&(-1!==u.indexOf(t)||c.test(t)))return 2===e.quotingType?'"'+t+'"':"'"+t+"'";var a=e.indent*Math.max(1,r),p=-1===e.lineWidth?-1:Math.max(Math.min(e.lineWidth,40),e.lineWidth-a),d=i||e.flowLevel>-1&&r>=e.flowLevel;switch(A(t,d,e.indent,p,function(t){return function(e,t){for(var n=0,r=e.implicitTypes.length;n<r;n+=1)if(e.implicitTypes[n].resolve(t))return!0;return!1}(e,t)},e.quotingType,e.forceQuotes&&!i,o)){case 1:return t;case 2:return"'"+t.replace(/'/g,"''")+"'";case 3:return"|"+w(t,e.indent)+x(f(t,a));case 4:return">"+w(t,e.indent)+x(f(function(e,t){var n,r,i=/(\n+)([^\n]*)/g,o=(l=e.indexOf("\n"),l=-1!==l?l:e.length,i.lastIndex=l,C(e.slice(0,l),t)),a="\n"===e[0]||" "===e[0];var l;for(;r=i.exec(e);){var u=r[1],c=r[2];n=" "===c[0],o+=u+(a||n||""===c?"":"\n")+C(c,t),a=n}return o}(t,p),a));case 5:return'"'+function(e){for(var t="",n=0,r=0;r<e.length;n>=65536?r+=2:r++){n=v(e,r);var i=l[n];!i&&m(n)?(t+=e[r],n>=65536&&(t+=e[r+1])):t+=i||s(n)}return t}(t)+'"';default:throw new n("impossible error: invalid scalar style")}}()}function w(e,t){var n=b(e)?String(t):"",r="\n"===e[e.length-1];return n+(r&&("\n"===e[e.length-2]||"\n"===e)?"+":r?"":"-")+"\n"}function x(e){return"\n"===e[e.length-1]?e.slice(0,-1):e}function C(e,t){if(""===e||" "===e[0])return e;for(var n,r,i=/ [^ ]/g,o=0,a=0,l=0,u="";n=i.exec(e);)(l=n.index)-o>t&&(r=a>o?a:l,u+="\n"+e.slice(o,r),o=r+1),a=l;return u+="\n",e.length-o>t&&a>o?u+=e.slice(o,a)+"\n"+e.slice(a+1):u+=e.slice(o),u.slice(1)}function S(e,t,n,r){for(var i="",o=e.tag,a=0,l=n.length;a<l;a+=1){var u=n[a];e.replacer&&(u=e.replacer.call(n,String(a),u)),(T(e,t+1,u,!0,!0,!1,!0)||void 0===u&&T(e,t+1,null,!0,!0,!1,!0))&&(r&&""===i||(i+=d(e,t)),e.dump&&10===e.dump.charCodeAt(0)?i+="-":i+="- ",i+=e.dump)}e.tag=o,e.dump=i||"[]"}function I(t,r,a){for(var l=a?t.explicitTypes:t.implicitTypes,u=0,c=l.length;u<c;u+=1){var s=l[u];if((s.instanceOf||s.predicate)&&(!s.instanceOf||"object"===e(r)&&r instanceof s.instanceOf)&&(!s.predicate||s.predicate(r))){if(a?s.multi&&s.representName?t.tag=s.representName(r):t.tag=s.tag:t.tag="?",s.represent){var p=t.styleMap[s.tag]||s.defaultStyle,f=void 0;if("[object Function]"===i.call(s.represent))f=s.represent(r,p);else{if(!o.call(s.represent,p))throw new n("!<"+s.tag+'> tag resolver accepts not "'+p+'" style');f=s.represent[p](r,p)}t.dump=f}return!0}}return!1}function T(e,t,r,o,a,l,u){e.tag=null,e.dump=r,I(e,r,!1)||I(e,r,!0);var c=i.call(e.dump),s=o;o&&(o=e.flowLevel<0||e.flowLevel>t);var p,f,h="[object Object]"===c||"[object Array]"===c;if(h&&(f=-1!==(p=e.duplicates.indexOf(r))),(null!==e.tag&&"?"!==e.tag||f||2!==e.indent&&t>0)&&(a=!1),f&&e.usedDuplicates[p])e.dump="*ref_"+p;else{if(h&&f&&!e.usedDuplicates[p]&&(e.usedDuplicates[p]=!0),"[object Object]"===c)o&&0!==Object.keys(e.dump).length?(!function(e,t,r,i){var o="",a=e.tag,l=Object.keys(r);if(!0===e.sortKeys)l.sort();else if("function"==typeof e.sortKeys)l.sort(e.sortKeys);else if(e.sortKeys)throw new n("sortKeys must be a boolean or a function");for(var u=0,c=l.length;u<c;u+=1){var s="";i&&""===o||(s+=d(e,t));var p=l[u],f=r[p];if(e.replacer&&(f=e.replacer.call(r,p,f)),T(e,t+1,p,!0,!0,!0)){var h=null!==e.tag&&"?"!==e.tag||e.dump&&e.dump.length>1024;h&&(e.dump&&10===e.dump.charCodeAt(0)?s+="?":s+="? "),s+=e.dump,h&&(s+=d(e,t)),T(e,t+1,f,!0,h)&&(e.dump&&10===e.dump.charCodeAt(0)?s+=":":s+=": ",o+=s+=e.dump)}}e.tag=a,e.dump=o||"{}"}(e,t,e.dump,a),f&&(e.dump="&ref_"+p+e.dump)):(!function(e,t,n){for(var r="",i=e.tag,o=Object.keys(n),a=0,l=o.length;a<l;a+=1){var u="";""!==r&&(u+=", "),e.condenseFlow&&(u+='"');var c=o[a],s=n[c];e.replacer&&(s=e.replacer.call(n,c,s)),T(e,t,c,!1,!1)&&(e.dump.length>1024&&(u+="? "),u+=e.dump+(e.condenseFlow?'"':"")+":"+(e.condenseFlow?"":" "),T(e,t,s,!1,!1)&&(r+=u+=e.dump))}e.tag=i,e.dump="{"+r+"}"}(e,t,e.dump),f&&(e.dump="&ref_"+p+" "+e.dump));else if("[object Array]"===c)o&&0!==e.dump.length?(e.noArrayIndent&&!u&&t>0?S(e,t-1,e.dump,a):S(e,t,e.dump,a),f&&(e.dump="&ref_"+p+e.dump)):(!function(e,t,n){for(var r="",i=e.tag,o=0,a=n.length;o<a;o+=1){var l=n[o];e.replacer&&(l=e.replacer.call(n,String(o),l)),(T(e,t,l,!1,!1)||void 0===l&&T(e,t,null,!1,!1))&&(""!==r&&(r+=","+(e.condenseFlow?"":" ")),r+=e.dump)}e.tag=i,e.dump="["+r+"]"}(e,t,e.dump),f&&(e.dump="&ref_"+p+" "+e.dump));else{if("[object String]"!==c){if("[object Undefined]"===c)return!1;if(e.skipInvalid)return!1;throw new n("unacceptable kind of an object to dump "+c)}"?"!==e.tag&&k(e,e.dump,t,l,s)}if(null!==e.tag&&"?"!==e.tag){var m=encodeURI("!"===e.tag[0]?e.tag.slice(1):e.tag).replace(/!/g,"%21");m="!"===e.tag[0]?"!"+m:"tag:yaml.org,2002:"===m.slice(0,18)?"!!"+m.slice(18):"!<"+m+">",e.dump=m+" "+e.dump}}return!0}function O(e,t){var n=[],r=[];j(e,n,r);for(var i=r.length,o=0;o<i;o+=1)t.duplicates.push(n[r[o]]);t.usedDuplicates=new Array(i)}function j(t,n,r){if(null!==t&&"object"===e(t)){var i=n.indexOf(t);if(-1!==i)-1===r.indexOf(i)&&r.push(i);else if(n.push(t),Array.isArray(t))for(var o=0,a=t.length;o<a;o+=1)j(t[o],n,r);else for(var l=Object.keys(t),u=0,c=l.length;u<c;u+=1)j(t[l[u]],n,r)}}return be.dump=function(e,t){var n=new p(t=t||{});n.noRefs||O(e,n);var r=e;return n.replacer&&(r=n.replacer.call({"":r},"",r)),T(n,0,r,!0,!0)?n.dump+"\n":""},be}var ke=t(function(){if(ve)return $;ve=1;var e=ge(),t=Ae();function n(e,t){return function(){throw new Error("Function yaml."+e+" is removed in js-yaml 4. Use yaml."+t+" instead, which is now safe by default.")}}return $.Type=z(),$.Schema=Q(),$.FAILSAFE_SCHEMA=ne(),$.JSON_SCHEMA=le(),$.CORE_SCHEMA=ue(),$.DEFAULT_SCHEMA=me(),$.load=e.load,$.loadAll=e.loadAll,$.dump=t.dump,$.YAMLException=J(),$.types={binary:pe(),float:ae(),map:te(),null:re(),pairs:de(),set:he(),timestamp:ce(),bool:ie(),int:oe(),merge:se(),omap:fe(),seq:ee(),str:X()},$.safeLoad=n("safeLoad","load"),$.safeLoadAll=n("safeLoadAll","loadAll"),$.safeDump=n("safeDump","dump"),$}()),we=ke.Type,xe=ke.Schema,Ce=ke.FAILSAFE_SCHEMA,Se=ke.JSON_SCHEMA,Ie=ke.CORE_SCHEMA,Te=ke.DEFAULT_SCHEMA,Oe=ke.load,je=ke.loadAll,Me=ke.dump,Fe=ke.YAMLException,Ee=ke.types,Ne=ke.safeLoad,Le=ke.safeLoadAll,_e=ke.safeDump;e.CORE_SCHEMA=Ie,e.DEFAULT_SCHEMA=Te,e.FAILSAFE_SCHEMA=Ce,e.JSON_SCHEMA=Se,e.Schema=xe,e.Type=we,e.YAMLException=Fe,e.default=ke,e.dump=Me,e.load=Oe,e.loadAll=je,e.safeDump=_e,e.safeLoad=Ne,e.safeLoadAll=Le,e.types=Ee,Object.defineProperty(e,"__esModule",{value:!0})});


      return module.exports
    })()
// <<< EMBEDDED js-yaml (END) <<<

    /** 版本标记：用来分辨页面里跑的是哪一版代码（换 client.js 后刷新页面即可）。 */
    const MARK = 'v27' // v27 = 退役消费关系展示（只留实体/入口/决策历史与实体计数）· v26 = 入口指针上屏 + 去掉死的「最近会话」排序
    // 改版本号时同步改提交信息，否则标记指向错的版本
    const VIEW_FILE = 'view.json'
    /** 账本文件名（与 core/src/domain/entity.ts 的 entityFilePath 返回的 entity.yaml 一致）。 */
    const YAML_FILE = 'entity.yaml'
    const DEFAULT_ROOT = '.sanji'
    /** 分页上限（防死循环）。 */
    const MAX_PAGES = 40
    /** 拼接上限（万一分页契约被违反也不许把内存撑爆）。 */
    const MAX_CHARS = 8 * 1024 * 1024
    /** locale 命名空间。 */
    const NS = 'sanji-entities'
    /** 资源地址前缀。 */
    const RESOURCE = 'dsh-resource://file/session/'

    // 主题 token
    // 只用主题 token，硬编码颜色在深色模式下不可读；拼错 token 名不报错，CSS 变量查不到会静默失效
    const RADIUS_SM = 'var(--dsw-radius-sm, 6px)'
    const RADIUS_CARD = 'var(--dsw-radius-md, 8px)'
    /** 强调色（选中卡片边框、链接式按钮文字、时间线 consume 圆点）；interactive-bg-primary 不存在，用了会静默失效。 */
    const ACCENT = 'var(--dsw-alias-state-business-primary)'
    /** 主按钮文字色（label-primary-inverted），配 ACCENT 底。 */
    const ON_ACCENT = 'var(--dsw-alias-label-primary-inverted)'
    // 外壳的圆角 / 遮罩 / 浮起阴影归框架，不要加回 RADIUS_PANEL / MASK_BG / ELEVATION
    function token(name) {
      return 'var(--dsw-alias-' + name + ')'
    }

    /**
     * 悬停 / 焦点态
     *
     * 内联 style 写不了 :hover 与 :focus-visible，而焦点可见性不能靠 JS 模拟（键盘用户靠它知道自己在哪）
     * ⇒ 注入一段样式，选择器一律限定在 [data-sanji-*] 上，不碰宿主任何元素
     * 作用域用属性选择器而不是类名：面板不引入 class，机器锚点已经是唯一稳定的身份
     *
     * token 名写成完整的 var(...) 字面量，不能用 token('…') 拼：
     * tokens.test.ts 的扫描器按 --dsw-* 正则扫字面量，拼接时那半截前缀会被当成一个名字只有前缀的真 token 判红
     */
    const STYLE_ID = 'sanji-entities-style'
    const STYLE_CSS = [
      '[data-sanji-card],[data-sanji-file]{background:transparent}',
      '[data-sanji-card][aria-expanded="true"]{background:var(--dsw-alias-bg-layer-2)}',
      '[data-sanji-card]:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '[data-sanji-file]:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '[data-sanji-file]:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}',
      '[data-sanji-card][aria-expanded="true"]:hover{background:var(--dsw-alias-interactive-bg-hover-accent)}',
      // 不写 outline:none —— 焦点环交给 UA，键盘可达性归它
      '[data-sanji-card]:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '[data-sanji-screen]:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '[data-sanji-screen]:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}',
    ].join('')
    /** 注入一次即可：同 id 已存在时不重复插（面板可能在同一页挂多次）。 */
    function ensureStyle() {
      try {
        const doc = typeof document === 'undefined' ? null : document
        if (!doc || typeof doc.createElement !== 'function') return
        if (doc.getElementById && doc.getElementById(STYLE_ID)) return
        const el = doc.createElement('style')
        el.id = STYLE_ID
        el.textContent = STYLE_CSS
        const head = doc.head || doc.documentElement
        if (head && typeof head.appendChild === 'function') head.appendChild(el)
      } catch (e) {
        /* 样式注入失败只丢悬停态，面板本体不受影响 */
      }
    }

    // 文案
    const ZH = {
      'review.title': '方案与决策',
      'review.materials': '资料与历史',
      'review.filter': '筛选方案',
      'review.search': '搜索方案、理由或意见',
      'review.all': '全部记录',
      'review.current': '未被取代',
      'review.decision': '未取代的决定',
      'review.pending': '待核实',
      'review.replaced': '已取代',
      'review.origin': '来源',
      'review.user': '用户确认',
      'review.project': '项目约束',
      'review.ai': 'AI 选择',
      'review.assumption': '暂定假设',
      'review.wait': '等待',
      'review.feedback': '用户意见',
      'review.unknown': '未标来源',
      'review.none': '没有匹配的方案记录',
      'review.check': '请核对假设和等待是否仍适用。',
      'review.earlier': '取代了',
      'review.later': '被取代于',
      'review.more': '查看更多记录',
      'review.preview': '预览方案',
      'review.raw': '显示原文',
      'review.render': '预览排版',
      'review.copyCode': '复制代码',
      'review.footnotes': '脚注',
      'review.copy': '复制引用',
      'review.copied': '已复制',
      'review.manual': '请手动复制以下引用',
      'review.quote': '引用到会话',
      'review.quoted': '已引用到草稿，可补充意见后发送。',
      'review.unavailable': '当前会话无法插入引用，请核对工作区或复制引用。',
      'review.root': '数据根',
      'review.entity': '实体',
      'review.event': '事件',
      'review.file': '文件',
      'review.legacy': '旧目录 · 只读',
      'review.source': '现行目录',
      'review.excerpt': '原文摘录',
      'guide.title': '实体看板',
      'guide.description': '按项目和维护范围找成果，打开交接说明和资料入口',
      'panel.title': 'sanji 实体',
      // tab 没有标题行（框架管），把"面板在读哪个文件"挂在统计行的 title 上
      // 悬停只写"数据从哪来"，不能写「账本快照 · .sanji/view.json」，默认直读账本不读 view.json，会显示不存在的文件名
      'panel.subtitle': '数据来自 sanji 账本',
      'panel.empty': '当前工作区暂无实体',
      'panel.emptyNamed': '当前工作区没有旧命名实体',
      'panel.workspace': '工作区',
      // 常驻行与空态分开：有健康实体 + 有坏账本时也要看得到少了几个，读不到与是空的必须分开表达
      'panel.skippedBanner': '读取不完整：有 {n} 处目录或账本未能完整读取，已显示可用的实体。',
      'panel.emptyFiltered': '没有符合条件的实体',
      'panel.loading': '读取中…',
      'panel.waiting': '等待会话…',
      // 关闭控件归框架（tab 自己的关闭钮），不要加 panel.close
      'panel.named': '旧目录',
      'panel.backCurrent': '返回现行',
      'panel.historical': '旧命名实体 · 只读',
      'panel.refresh': '刷新',
      'panel.autoOn': '自动刷新：开',
      'panel.autoOff': '自动刷新：关',
      // 不要写「顶栏那个按钮要在会话里点」：正文是右侧栏 tab 或主区 View，用户已在一格里
      'panel.noSession': '这一格没带上会话 —— 请切到一个会话，再从那里打开。',
      'panel.noWorkspace': '当前会话的工作目录尚未解析，暂时无法读取账本。',
      // 不要把内部服务名写进文案；workspaceFiles 换成用户看得懂的"文件服务"
      'panel.namespace': '读不到文件服务',
      'panel.readFailed': '读取失败',
      // 提示语要说明"面板在找什么"，数据根是可配置的，不要断言"sanji 没写账本"；保留路径与下一步
      'panel.noSnapshot': '没有找到 sanji 的数据 —— 面板找的是数据根下的 ' + VIEW_FILE + '。先让 sanji 写一次（init / update / note 任一）就会生成；如果你改过数据根目录，请核对下方路径',
      'panel.triedPaths': '已试过：',
      'panel.emptySnapshot': '数据是空的',
      // 不要给已删的文案键留空字符串墓碑，说明写在这里
      'panel.staleWarn': '这是别的实体的产物，可能已过期。',
      'discovery.current': '搜索现行实体',
      'discovery.named': '搜索旧目录实体',
      'discovery.hint': '{source} · 在所选状态内查名称、ID、项目、维护范围或入口；不搜索正文。',
      'discovery.project': '项目',
      'discovery.scope': '维护范围',
      'discovery.count': '匹配 {n} 个实体',
      'discovery.clear': '清空搜索',
      'discovery.reset': '清除筛选',
      'discovery.unreadable': '当前目录没有可显示的账本',
      'finder.placeholder': '名称、ID 或关键词，空格分词',
      'finder.projects': '全部项目',
      'finder.unassigned': '未指定项目',
      'finder.relevance': '匹配度',
      'finder.expand': '展开资料',
      'finder.collapse': '收起资料',
      'handoff.external': '在宿主中打开',
      'finder.byDate': '按日期分组',
      'filter.all': '全部',
      'filter.active': '在做',
      'filter.closed': '已了结',
      'sort.activity': '最近活动',
      'sort.created': '创建时间',
      'sort.name': '名字',
      'col.created': '创建',
      'col.lastActive': '最后活动',
      // 不要把 event_log 这个内部字段名写进标题
      'detail.timeline': '决策历史',
      'detail.noEvents': '（无事件）',
      'detail.openFail': '打不开',
      // 列标题不要用没有上下文的代词；删屏时逐条查哪些键没有 t() 消费者，界面标签里不许有内部黑话、警告记号、整句设计说明
      'view.board': '看板',
      'view.timeline': '时间线',
      'view.switch': '切换界面',
      // 顶部主区 View tab 的标签（与「上下文」「编队」同一行）
      'view.tab': '实体',
      'feed.title': '全局活动流',
      'feed.count': '条事件',
      'feed.empty': '还没有任何事件',
      'feed.dayCount': '天',
      // 不要写「（受上面的搜索 / 状态 / 筛选影响）」这类话，筛选控件本身看得见
      'stat.total': '实体',
      'stat.active': '在做',
      'stat.closed': '已了结',
      // 不要写「快照」，内部名词；那个位置只印时间
      'events.more': '条事件',
      // 事件名与字段标签不许以裸枚举 / 裸 JSON 上屏
      'ev.init': '建立',
      // 第四类事件：会话自己记的一条陈述（sanji_note）
      'ev.note': '记录',
      // mark 承载 sanji_update 的三类变更（名称 / 入口 / 状态），不只状态；写「改状态」会让改名字、改入口也显示成改状态
      'ev.update': '更新',
      // note 的四种 kind，每个都要有人话，否则面板上会露出 decision 这种内部值
      'nk.goal': '目标变了',
      'nk.decision': '决定',
      'nk.wait': '在等',
      'nk.progress': '验证边界',
      'ev.kind': '类型',
      'ev.text': '内容',
      'ev.status': '状态',
      'ev.reason': '理由',
      // mark 的 detail.changes 逐键摊开：值是 {from, to}，直接上屏就是裸 JSON
      'ev.name': '名称',
      'ev.entry': '入口',
      'ev.unset': '（未指定）',
      // note 的 detail.supersedes：事件 id 数组，措辞要带上"取代只是记录"
      'ev.supersedes': '显式取代',
      // 入口指针是接手第一眼要看的东西；未指定与有值必须分开表达
      'detail.entry': '入口',
      'detail.entryNone': '未指定',
      'handoff.title': '接手资料',
      'handoff.handoff': '交接说明',
      'handoff.entry': '成果入口',
      'handoff.docs': '成果索引',
      'handoff.research': '调研索引',
      'handoff.loading': '正在核对资料…',
      'handoff.empty': '未找到接手资料，可先看下方决策历史。',
      'handoff.failed': '未能读取资料目录，可先看下方决策历史。',
      'handoff.partial': '部分资料未能核对。',
      'handoff.unsafe': '入口路径无法安全打开。',
      'handoff.missing': '指定的入口文件未找到。',
      'handoff.unavailable': '打不开文件：当前宿主没有文件预览。',
      'reader.title': '实体文件',
      'reader.find': '在此实体中查找文件名或路径',
      'reader.root': '根目录',
      'reader.up': '上一级',
      'reader.clear': '清空',
      'reader.partial': '仅显示部分文件，部分目录未读取或列表已截断。',
      'reader.failed': '无法读取此目录。',
      'reader.none': '未找到匹配文件',
      'reader.empty': '此目录没有可浏览的文件',
      'reader.more': '显示更多',
      'reader.back': '返回列表',
      'reader.open': '打开原文',
      'reader.previous': '上一页',
      'reader.next': '下一页',
      'reader.lines': '第 {range} 行',
      'reader.noText': '空文件',
      'reader.notText': '非 UTF-8 文本，无法在此阅读。',
      'reader.large': '文本页过大，无法在此阅读。',
      'reader.error': '无法读取文件，可能已移动或没有权限。',
    }
    const EN = {
      'review.title': 'Plans & decisions',
      'review.materials': 'Files & history',
      'review.filter': 'Filter plans',
      'review.search': 'Search decisions and feedback',
      'review.all': 'All notes',
      'review.current': 'Not superseded',
      'review.decision': 'Active decisions',
      'review.pending': 'To check',
      'review.replaced': 'Superseded',
      'review.origin': 'Origin',
      'review.user': 'User confirmed',
      'review.project': 'Project constraint',
      'review.ai': 'AI choice',
      'review.assumption': 'Assumption',
      'review.wait': 'Waiting',
      'review.feedback': 'User feedback',
      'review.unknown': 'Unspecified origin',
      'review.none': 'No matching notes',
      'review.check': 'Check whether these assumptions or waits still apply.',
      'review.earlier': 'Supersedes',
      'review.later': 'Superseded by',
      'review.more': 'Show more notes',
      'review.preview': 'Preview plan',
      'review.raw': 'Show source',
      'review.render': 'Preview',
      'review.copyCode': 'Copy code',
      'review.footnotes': 'Footnotes',
      'review.copy': 'Copy reference',
      'review.copied': 'Copied',
      'review.manual': 'Copy this reference manually',
      'review.quote': 'Add to chat',
      'review.quoted': 'Added to draft. Add your feedback before sending.',
      'review.unavailable': 'Cannot insert here. Check the workspace or copy the reference.',
      'review.root': 'Data root',
      'review.entity': 'Entity',
      'review.event': 'Event',
      'review.file': 'File',
      'review.legacy': 'Legacy · read only',
      'review.source': 'Current directory',
      'review.excerpt': 'Excerpt',
      'guide.title': 'Entity board',
      'guide.description': 'Find outcomes by project or scope and open their handoff files',
      'panel.title': 'sanji entities',
      // 见中文那份的说明（挂在统计行的 title 上）
      'panel.subtitle': 'Data from the sanji ledger',
      'panel.empty': 'No entities in this workspace yet',
      'panel.emptyNamed': 'No legacy entities in this workspace',
      'panel.workspace': 'Workspace',
      'panel.skippedBanner': 'Incomplete scan: {n} directories or ledgers could not be read in full. Available entities are shown.',
      'panel.emptyFiltered': 'No entities match',
      'panel.loading': 'Loading…',
      'panel.waiting': 'Waiting for a session…',
      // 不要加 panel.close（关闭控件归框架）
      'panel.named': 'Old folders',
      'panel.backCurrent': 'Back to current',
      'panel.historical': 'Named folders · Read only',
      'panel.refresh': 'Refresh',
      'panel.autoOn': 'Auto-refresh: on',
      'panel.autoOff': 'Auto-refresh: off',
      'panel.noSession': 'This pane carried no session — switch to a session and open it from there.',
      'panel.noWorkspace': 'Waiting for the current session’s working directory.',
      'panel.namespace': 'Cannot reach the file service',
      'panel.readFailed': 'Reading failed',
      'panel.noSnapshot': 'No sanji data found — the panel looks for ' + VIEW_FILE + ' under the data root. Any sanji write (init / update / note) creates it; if you changed the data root, check the probed paths below',
      'panel.triedPaths': 'tried: ',
      'panel.emptySnapshot': 'The data is empty',
      // 不要给 panel.hint 留空键（见中文那份的说明：留注释比留空键有用）
      'panel.staleWarn': 'This belongs to another entity and may be stale.',
      'discovery.current': 'Search current entities',
      'discovery.named': 'Search entities in old folders',
      'discovery.hint': '{source} · Search names, IDs, projects, scopes or entry paths within the selected status. Document contents are not searched.',
      'discovery.project': 'Project',
      'discovery.scope': 'Scope',
      'discovery.count': 'Matches: {n}',
      'discovery.clear': 'Clear search',
      'discovery.reset': 'Clear filters',
      'discovery.unreadable': 'No readable ledgers in this directory',
      'finder.placeholder': 'Name, ID or words separated by spaces',
      'finder.projects': 'All projects',
      'finder.unassigned': 'No project',
      'finder.relevance': 'Relevance',
      'finder.expand': 'View files',
      'finder.collapse': 'Collapse',
      'handoff.external': 'Open in host',
      'finder.byDate': 'Group by date',
      'filter.all': 'All',
      'filter.active': 'Active',
      'filter.closed': 'Closed',
      'sort.activity': 'Last activity',
      'sort.created': 'Created',
      'sort.name': 'Name',
      'col.created': 'Created',
      'col.lastActive': 'Last activity',
      'detail.timeline': 'Decision history',
      'detail.noEvents': '(no events)',
      'detail.openFail': 'Cannot open',
      // 删屏时逐条查孤儿键（见中文那份的说明）
      'view.board': 'Board',
      'view.timeline': 'Timeline',
      'view.switch': 'Switch screen',
      'view.tab': 'Entities',
      'feed.title': 'Global activity feed',
      'feed.count': 'events',
      'feed.empty': 'No events yet',
      'feed.dayCount': 'days',
      // 不要写「（受筛选影响）」这类话（见中文那份的说明）
      'stat.total': 'entities',
      'stat.active': 'active',
      'stat.closed': 'closed',
      // 不要出现「快照」（见中文那份的说明）
      'events.more': 'events',
      'ev.init': 'created',
      'ev.note': 'noted',
      'ev.update': 'updated',
      'nk.goal': 'goal changed',
      'nk.decision': 'decision',
      'nk.wait': 'waiting for',
      'nk.progress': 'verification boundary',
      'ev.kind': 'kind',
      'ev.text': 'content',
      'ev.status': 'status',
      'ev.reason': 'reason',
      'ev.name': 'name',
      'ev.entry': 'entry',
      'ev.unset': '(unset)',
      'ev.supersedes': 'explicitly supersedes',
      'detail.entry': 'Entry',
      'detail.entryNone': 'unset',
      'handoff.title': 'Handoff materials',
      'handoff.handoff': 'Handoff',
      'handoff.entry': 'Entry file',
      'handoff.docs': 'Document index',
      'handoff.research': 'Research index',
      'handoff.loading': 'Checking files…',
      'handoff.empty': 'No handoff files found. See the decision history below.',
      'handoff.failed': 'Could not read the material folders. See the decision history below.',
      'handoff.partial': 'Some files could not be checked.',
      'handoff.unsafe': 'The entry path cannot be opened safely.',
      'handoff.missing': 'The configured entry file was not found.',
      'handoff.unavailable': 'File preview is unavailable.',
      'reader.title': 'Entity files',
      'reader.find': 'Find a file name or path in this entity',
      'reader.root': 'Root',
      'reader.up': 'Up',
      'reader.clear': 'Clear',
      'reader.partial': 'Only some files are shown. Some folders were skipped or listings were truncated.',
      'reader.failed': 'Cannot read this folder.',
      'reader.none': 'No matching files',
      'reader.empty': 'No browsable files in this folder',
      'reader.more': 'Show more',
      'reader.back': 'Back to list',
      'reader.open': 'Open original',
      'reader.previous': 'Previous',
      'reader.next': 'Next',
      'reader.lines': 'Lines {range}',
      'reader.noText': 'Empty file',
      'reader.notText': 'Only UTF-8 text can be read here.',
      'reader.large': 'This text page is too large to display.',
      'reader.error': 'Cannot read the file. It may have moved or access was denied.',
    }
    function translator(props) {
      const t = props && props.t
      return function (key) {
        if (typeof t === 'function') {
          try {
            const value = t(key)
            if (typeof value === 'string' && value !== '' && value !== key) return value
          } catch (e) {
            /* 翻译坏了不该让面板变空白 */
          }
        }
        return Object.prototype.hasOwnProperty.call(ZH, key) ? ZH[key] : key
      }
    }

    // 不要用模块级状态在槽之间交接（shared / publish / subscribe / useSharedState），这里没有跨槽共享状态的需求，shared.sessionId 会被另一个会话的点击覆盖

    // 取远端命名空间（正本形状 + 兜底，带诊断串）
    function namespaceOf(ctx) {
      const seen = []
      function attempt(label, read) {
        try {
          const value = read()
          const usable = !!value && typeof value.read === 'function'
          seen.push(
            label + '=' + (value === undefined ? 'undefined' : value === null ? 'null' : typeof value) + (usable ? '✓' : ''),
          )
          return usable ? value : undefined
        } catch (e) {
          seen.push(label + '=throw')
          return undefined
        }
      }
      const ns =
        attempt('remote.workspaceFiles', function () {
          return ctx.remote ? ctx.remote.workspaceFiles : undefined
        }) ||
        attempt('get', function () {
          return typeof ctx.get === 'function' ? ctx.get('remote:workspaceFiles') : undefined
        })
      return { ns: ns, shapes: seen.join(' ') }
    }

    function useWorkspace(useProjection) {
      return workspaceOf(useProjection?.('workingDirectory'), useProjection?.('workingDirectoryHost'), useProjection?.('sanjiDataRoot'))
    }

    function workspaceOf(local, host, root) {
      const dataRoot = root ?? DEFAULT_ROOT
      if (!safeParts(dataRoot) || dataRoot.includes('/')) return null
      if (host !== null && (typeof host?.id !== 'string' || !host.id)) return null
      const raw = host === null ? local : host.cwd
      if (typeof raw !== 'string') return null
      const cwd = raw.replace(/\\/g, '/')
      if (!/^(?:[a-z]:\/|\/(?!\/)|\/\/[^/]+\/[^/]+)/i.test(cwd) || /[\x00-\x1f]|(?:^|\/)\.{1,2}(?:\/|$)/.test(cwd)) return null
      return { cwd, hostId: host?.id, dataRoot }
    }

    function locationOf(workspace, relative) {
      const parts = relative === '.' ? [] : safeParts(relative)
      if (!workspace || !parts) throw new Error('workspaceFiles: invalid location')
      const { cwd, hostId } = workspace
      const path = parts.length ? cwd.replace(/\/+$/, '') + '/' + parts.join('/') : cwd
      return hostId ? { path, hostId } : { path }
    }

    function scopedWf(wf, sid, workspace, lifetime) {
      const at = (path, signal) => {
        if (!sid) throw new Error('workspaceFiles: missing session')
        signal?.throwIfAborted()
        return locationOf(workspace, path)
      }
      return {
        list: (path, signal = lifetime) => wf.list(sid, at(path, signal), signal),
        read: (path, range, signal = lifetime) => wf.read(sid, at(path, signal), range, signal),
        stat: typeof wf.stat === 'function' ? (path, signal) => wf.stat(sid, at(path, signal), signal) : undefined,
        changes: (path, signal) => wf.changes(sid, at(path, signal), signal),
      }
    }

    async function viewVersion(sc, path, signal) {
      if (!sc.stat) return undefined
      try {
        const result = await sc.stat(path, signal)
        if (result?.ok === false) return result.error?.code === 'workspace-file/not-found' ? null : undefined
        return (result?.value ?? result)?.version
      } catch {
        return undefined
      }
    }

    async function readView(ctx, sessionId, source, workspace, signal = new AbortController().signal, subscribing = false) {
      const t = translator(null)
      if (!sessionId) return { error: '（' + MARK + '）' + t('panel.noSession') }
      if (!workspace) return { error: t('panel.noWorkspace') }
      const picked = namespaceOf(ctx)
      if (!picked.ns) {
        return { error: '（' + MARK + '）' + t('panel.namespace') + ' [ ' + picked.shapes + ' ]' }
      }
      const sc = scopedWf(picked.ns, sessionId, workspace, signal)

      const dataRoot = workspace.dataRoot ?? DEFAULT_ROOT
      const viewPath = dataRoot + '/' + VIEW_FILE
      const tried = [viewPath]
      const fromLedger = (source || DATA_SOURCE) === 'ledger' || source === 'named'
      try {
        const version = subscribing && typeof picked.ns.changes === 'function' ? await viewVersion(sc, viewPath, signal) : undefined
        if (fromLedger) {
          const root = await ledgerRoot(sc, dataRoot)
          const led = await readLedgerModel(sc, root, source === 'named')
          return { model: led.model, viewPath: null, source: source || DATA_SOURCE, skipped: led.skipped || 0, dataRoot, version }
        }

        // Remote 调用返回的是 RemoteResult 信封（{ok:true,value} / {ok:false,error}），不是裸页；正本 dsh-client-ui-sidebar-documentpreview/lib/client.js:1188
        // 不传 limit，页长由宿主 cap 决定，写死会在 cap 变小时 bad-request
        let text = ''
        let offset = 1
        for (let page = 0; page < MAX_PAGES; page++) {
          const raw = await sc.read(viewPath, { offset })
          if (raw && raw.ok === false) return { error: messageFor(raw.error, t, tried) }
          const body = raw && raw.ok === true && raw.value ? raw.value : raw
          if (!body || typeof body !== 'object') break
          const part = typeof body.text === 'string' ? body.text : ''
          if (part !== '') text += (text === '' ? '' : '\n') + part
          if (body.eof === true) break
          const lines = typeof body.lines === 'number' ? body.lines : part === '' ? 0 : part.split('\n').length
          if (lines <= 0) break
          const base = typeof body.offset === 'number' ? body.offset : offset
          offset = base + lines
          if (text.length > MAX_CHARS) break
        }
        if (!text.trim()) return { error: t('panel.emptySnapshot') + '（' + viewPath + '）' }
        return { model: normalizeViewModel(JSON.parse(text)), viewPath, source: 'snapshot', dataRoot, version }
      } catch (e) {
        return { error: messageFor(e, t, fromLedger ? null : tried) }
      }
    }

    /**
     * 数据源（ledger 直读账本 / snapshot 读 view.json）
     *
     * 构建期常量，不是运行时配置：从 ctx 读未声明的服务会当场抛并被 try/catch 吞掉 ⇒ 静默失败，宿主没有这个服务可声明
     * 想切就改这一行再重载面板
     * 默认 ledger：view.json 只在 sanji 写操作时刷新 ⇒ 读它必然滞后
     */
    const DATA_SOURCE = 'ledger'

    async function ledgerDirectory(sc, path) {
      const raw = await sc.list(path)
      if (raw && raw.ok === false) throw raw.error
      const body = raw && raw.ok === true ? raw.value : raw
      if (!body || !Array.isArray(body.entries)) throw new Error('workspaceFiles.list: ' + path)
      return { path, entries: body.entries, truncated: body.truncated === true }
    }

    async function ledgerRoot(sc, path) {
      try {
        return await ledgerDirectory(sc, path)
      } catch (e) {
        const reason = String(e?.code || e?.message || e)
        if (!/^(?:ENOENT|(?:workspace-file\/)?not-found)(?:$|[:\s])/i.test(reason)) throw e
        return { path, entries: [], truncated: false }
      }
    }

    function routingFields(raw) {
      const fields = {}
      for (const key of ['project', 'scope']) {
        const value = raw[key]
        if (typeof value === 'string' && value.trim() && !/[\x00-\x1f\x7f]/.test(value)) {
          fields[key] = value.trim()
        }
      }
      return fields
    }

    /**
     * 把快照原样读出的旧/新 ViewModel 归一化成当前形状：
     *   { generatedAt, entities, counts: { total, active, closed } }，实体只保留当前 ViewEntity 的字段。
     * 旧快照可能还带 entity.sources / entity.delivers / 顶层 edges / counts.edges —— 不报错，但不再透传、不再由它们推导。
     * 项目和维护范围按账本规则保留有效值；缺字段时沿用渲染层的既有缺省。
     */
    function normalizeViewModel(raw) {
      const src = isPlainLedgerObject(raw) ? raw : {}
      const entities = (Array.isArray(src.entities) ? src.entities : []).filter(isPlainLedgerObject).map(function (e) {
        return {
          id: e.id,
          name: e.name,
          ...routingFields(e),
          status: e.status,
          entry: e.entry === undefined ? null : e.entry,
          lastActiveAt: e.lastActiveAt,
          createdAt: e.createdAt,
          eventCounts: e.eventCounts,
          // 全量事件原样保留（含 legacy consume 事件的数据；显示层按决策集合过滤）
          events: e.events,
        }
      })
      const counts = isPlainLedgerObject(src.counts) ? src.counts : {}
      return {
        generatedAt: src.generatedAt,
        entities: entities,
        counts: {
          total: typeof counts.total === 'number' ? counts.total : 0,
          active: typeof counts.active === 'number' ? counts.active : 0,
          closed: typeof counts.closed === 'number' ? counts.closed : 0,
        },
      }
    }

    // 直读账本（不读快照）
    // view.json 只在 sanji 写操作时刷新 ⇒ 面板看到的是滞后的，直读账本没有这一层滞后
    // 目录枚举没有稳定契约，对 list 的返回极度宽容：形状对不上就当没这一项，绝不抛
    // 浏览器 require 只认宿主冻结表 ⇒ 把 js-yaml 内联进本文件
    // 账本有锚点（共享数组会被 js-yaml dump 成 &ref / *ref），解析器必须支持锚点；旧账本里的 relationships.sources 仍可解析，但不再进入视图模型
    // 与 view.ts 的 buildViewModel 归一化后必须同形（验收标准：同一数据根两条路结果必须一致），用对比测试钉住
    const ID_ONLY_LEDGER_DIR_RE = /^(\d{8}-\d+)$/

    /** 非 null、非数组的普通对象（与 core `isPlainObject` 同一判据）。 */
    function isPlainLedgerObject(v) {
      return typeof v === 'object' && v !== null && !Array.isArray(v)
    }

    function isYearMonthName(name) {
      return /^\d{4}-\d{2}$/.test(String(name || ''))
    }
    function isDayName(name) {
      return /^\d{2}$/.test(String(name || ''))
    }

    /**
     * 实体 id 比较（数值序：先日期、再序号），移植自 paths.ts 的 compareEntityId
     * 不能用字符串比较：-9 会排在 -12 前面 ⇒ 一天 ≥10 个实体时顺序错
     * 不能用 localeCompare：依赖运行环境 locale ⇒ 同数据在不同机器上顺序可能不同
     */
    function compareEntityId(a, b) {
      const ka = /^(\d{8})-(\d+)$/.exec(String(a))
      const kb = /^(\d{8})-(\d+)$/.exec(String(b))
      const pa = ka ? [Number(ka[1]), Number(ka[2])] : null
      const pb = kb ? [Number(kb[1]), Number(kb[2])] : null
      if (pa && pb) return pa[0] - pb[0] || pa[1] - pb[1]
      if (pa) return -1
      if (pb) return 1
      return a < b ? -1 : a > b ? 1 : 0
    }


    /**
     * 把一份账本文本变成 view.ts 的 ViewEntity（同形是硬要求）
     * 宽松兜底（账本可能被手改）：缺字段按缺省展开、坏 YAML 返回 null 让调用方跳过，与 entity.ts 的 parseEntity 同一条纪律
     * entry 与事件 id 必须保留（快照与直接读取同形）：entry 未指定 / 空 ⇒ null；旧事件没有持久 id ⇒ 按原数组位置派生 legacy-<1-based>，必须先编号再过滤非普通对象（先过滤会让编号整体前移）
     */
    function viewEntityFromLedger(raw, relDir) {
      if (!isPlainLedgerObject(raw)) return null
      const id = String(raw.id ?? '')
      if (!id) return null
      let entry = null
      if (raw.entry !== undefined && raw.entry !== null) {
        if (typeof raw.entry !== 'string') return null
        entry = raw.entry.trim().replace(/\\/g, '/')
        if (!entry || entry.includes('\0') || entry.startsWith('/') ||
            /^[A-Za-z]:/.test(entry) || entry.split('/').includes('..')) return null
      }
      const log = Array.isArray(raw.event_log) ? raw.event_log : []

      const counts = {}
      let createdAt = ''
      const events = []
      let lastAt = ''
      for (let i = 0; i < log.length; i++) {
        const ev = log[i]
        // 编号基于原数组位置 i（不是过滤后的计数）
        if (!isPlainLedgerObject(ev)) continue
        // 与 core 的 buildViewModel 同一口径：这里不做 String() 归一，缺 at / type 时让键保持 undefined（JSON.stringify 后两条路才会逐字节相同）
        counts[ev.type] = (counts[ev.type] || 0) + 1
        // 创建时间：认类型不认位置（手改 yaml 后顺序不保证）
        if (ev.type === 'init' && !createdAt) createdAt = ev.at
        lastAt = ev.at
        const o = {
          id: typeof ev.id === 'string' && ev.id !== '' ? ev.id : 'legacy-' + (i + 1),
          at: ev.at,
          type: ev.type,
        }
        // by / detail 缺省时不出现在对象里（与 view.ts 同一条细节）
        if (ev.by !== undefined) o.by = ev.by
        if (ev.detail !== undefined) o.detail = ev.detail
        events.push(o)
      }

      return {
        id: id,
        name: String(raw.name ?? ''),
        ...routingFields(raw),
        // 必须与 core 的 parseEntity 逐字同一条表达式（entity.ts）：raw.status === 'closed' ? 'closed' : 'active'，任何非 closed 的值（含缺失 / 手改成 Closed / done）一律算 active
        status: raw.status === 'closed' ? 'closed' : 'active',
        // 与 core 的 assertEntryPath 一致地归一相对路径；不在客户端观察文件存在性
        entry,
        // 末条普通对象事件的 at（与 core 过滤后的 event_log 末条一致）
        lastActiveAt: events.length ? lastAt : '',
        createdAt: createdAt,
        eventCounts: counts,
        events: events,
      }
    }

    async function readLedgerModel(sc, root, named) {
      let skipped = root.truncated ? 1 : 0
      const ls = async function (p) {
        try {
          const dir = await ledgerDirectory(sc, p)
          if (dir.truncated) skipped++
          return dir.entries
        } catch {
          skipped++
          return []
        }
      }
      /** 读一个文本文件（宽容：失败 → null），同样按行分页拼（与读快照同一套）。 */
      const readText = async function (p) {
        try {
          let text = ''
          let offset = 1
          for (let page = 0; page < MAX_PAGES; page++) {
            const raw = await sc.read(p, { offset })
            if (raw && raw.ok === false) return null
            const body = raw && raw.ok === true && raw.value ? raw.value : raw
            if (!body || typeof body.text !== 'string') return null
            const part = body.text
            if (part !== '') text += (text === '' ? '' : '\n') + part
            if (body.eof === true) return text || null
            const lines = typeof body.lines === 'number' ? body.lines : part === '' ? 0 : part.split('\n').length
            if (lines <= 0 || text.length > MAX_CHARS) break
            offset = (typeof body.offset === 'number' ? body.offset : offset) + lines
          }
          return null
        } catch (e) {
          return null
        }
      }

      const byId = new Map()
      for (const ym of root.entries) {
        if (!ym || ym.type !== 'directory' || !isYearMonthName(ym.name)) continue
        const ymPath = root.path + '/' + ym.name
        for (const dd of await ls(ymPath)) {
          if (!dd || dd.type !== 'directory' || !isDayName(dd.name)) continue
          const ddPath = ymPath + '/' + dd.name
          for (const ent of await ls(ddPath)) {
            if (!ent || ent.type !== 'directory') continue
            const match = named ? /^(.+?)--?(\d{8}-\d+)$/.exec(ent.name) : ID_ONLY_LEDGER_DIR_RE.exec(ent.name)
            if (!match || (named && (!match[1].trim() || /^-+$/.test(match[1])))) continue
            const id = named ? match[2] : match[1]
            if (id.slice(0, 8) !== ym.name.replace('-', '') + dd.name) continue
            const relDir = ym.name + '/' + dd.name + '/' + ent.name
            const absDir = ddPath + '/' + ent.name
            const text = await readText(absDir + '/' + YAML_FILE)
            if (text === null) {
              skipped++
              continue
            }
            let parsed = null
            try {
              parsed = yaml.load(text)
            } catch (e) {
              // 单份坏 YAML 跳过但不静默（与 scanEntities 同一条纪律）
              skipped++
              continue
            }
            // 与 scanEntities 同一条校验：yaml.id 必须与目录名解析出的 id 一致（不一致 = 手改/腐化 ⇒ 跳过，读路径一律以目录名为准）
            if (!parsed || String(parsed.id) !== id) {
              skipped++
              continue
            }
            const e = viewEntityFromLedger(parsed, relDir)
            if (!e) {
              skipped++
              continue
            }
            const previous = byId.get(id)
            const prefix = named ? match[1] : ''
            if (!previous || prefix < previous.prefix || (prefix === previous.prefix && relDir < previous.dir)) {
              byId.set(id, { entity: e, prefix, dir: relDir })
            }
          }
        }
      }

      const entities = Array.from(byId.values(), item => item.entity)
      entities.sort(function (a, b) {
        return compareEntityId(a.id, b.id)
      })

      return {
        model: {
          generatedAt: new Date().toISOString(),
          entities: named ? entities.map(e => ({ ...e, namedDir: byId.get(e.id).dir })) : entities,
          counts: {
            total: entities.length,
            active: entities.filter(function (e) {
              return e.status === 'active'
            }).length,
            closed: entities.filter(function (e) {
              return e.status === 'closed'
            }).length,
          },
        },
        // 跳过几份要说出来（静默少实体比报错更糟 —— 用户会以为实体没了）
        skipped,
      }
    }

    function safeParts(path) {
      if (typeof path !== 'string' || !path || /[\\:\x00-\x1f<>"|?*]/.test(path)) return null
      const parts = path.split('/').filter(p => p !== '.')
      const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
      return parts.length && parts.every(p => p && p !== '..' && !/[. ]$/.test(p) && !reserved.test(p)) ? parts : null
    }

    async function isReaderDirectory(sc, path, signal) {
      if (path === '.' || typeof sc.stat !== 'function') return true
      // list 会把目录链接报告成 directory；stat 拒绝非文件时才能区分真实目录和链接。
      const result = await sc.stat(path, signal)
      const error = result && result.ok === false && result.error
      return !!error && error.code === 'workspace-file/not-regular-file' && error.details && error.details.kind === 'directory'
    }

    function readerChild(item) {
      return item && (item.type === 'file' || item.type === 'directory') && !item.isSymlink &&
        safeParts(item.name) && !item.name.includes('/')
    }

    const READER_LINES = 160

    async function readMaterials(ctx, sessionId, root, entity, named, signal, workspace) {
      const { ns } = namespaceOf(ctx)
      const match = /^(\d{4})(\d{2})(\d{2})-\d+$/.exec(entity.id)
      if (!sessionId || !match || !ns || typeof ns.list !== 'function') throw Error()
      const rootParts = root === '.' ? [] : safeParts(root)
      const date = match[1] + '-' + match[2] + '/' + match[3] + '/'
      const dir = named ? entity.namedDir : date + entity.id
      if (!rootParts || !safeParts(dir) || !dir.startsWith(date) || dir.split('/').length !== 3 ||
          (named && !dir.endsWith('-' + entity.id))) throw Error()
      const base = rootParts.concat(dir.split('/'))
      const entry = safeParts(entity.entry)
      const candidates = new Map([['HANDOFF.md', 'handoff']])
      if (entry && !candidates.has(entry.join('/'))) candidates.set(entry.join('/'), 'entry')
      for (const [path, kind] of [['docs/INDEX.md', 'docs'], ['research/INDEX.md', 'research']]) {
        if (!candidates.has(path)) candidates.set(path, kind)
      }
      const sc = scopedWf(ns, sessionId, workspace)
      const listed = new Map()
      function list(path) {
        if (!listed.has(path)) listed.set(path, (async () => {
          if (signal?.aborted || !await isReaderDirectory(sc, path, signal)) return null
          const raw = await sc.list(path, signal)
          const entries = unwrapEntries(raw)
          const body = raw && raw.ok === true ? raw.value : raw
          // list.path 相对授权根，路径拼接始终以本次请求的目录为准。
          if (!entries || raw.ok === false) return null
          const children = entries.filter(readerChild)
          return { entries: children, truncated: body.truncated === true || children.length < entries.length }
        })().catch(() => null))
        return listed.get(path)
      }
      async function resolve(path, finalType, kind) {
        const relative = path === '' ? [] : safeParts(path)
        if (!relative || relative.join('/') !== path) throw Error()
        const parts = base.concat(relative)
        let parent = '.'
        for (let i = 0; i < parts.length; i++) {
          const listing = await list(parent)
          if (!listing) return { path, kind, state: 'unreadable' }
          const type = i === parts.length - 1 ? finalType : 'directory'
          if (!listing.entries.some(item => item && item.name === parts[i] && item.type === type)) {
            return { path, kind, state: listing.truncated ? 'unreadable' : 'absent' }
          }
          parent = parent === '.' ? parts[i] : parent + '/' + parts[i]
        }
        return { path, kind, state: finalType, address: parent }
      }
      async function directory(path) {
        const dir = await resolve(path, 'directory')
        return dir.address ? list(dir.address) : null
      }
      async function page(path, offset, request) {
        const { address } = await resolve(path, 'file')
        if (!address) throw Error()
        const parts = address.split('/')
        for (let i = 1; i < parts.length; i++) {
          if (request.aborted || !await isReaderDirectory(sc, parts.slice(0, i).join('/'), request)) throw Error()
        }
        const raw = await sc.read(address, { offset, limit: READER_LINES }, request)
        if (raw?.ok === false) throw raw.error
        const body = raw?.ok === true ? raw.value : raw
        if (typeof body?.text !== 'string' || (body.offset != null && body.offset !== offset)) throw Error()
        if (body.text.includes('\x00')) return { error: 'notText' }
        if (body.text.length > 256 * 1024) return { error: 'large' }
        const lines = body.lines ?? (body.text ? body.text.split('\n').length : 0)
        if (!Number.isInteger(lines) || lines < 0 || lines > READER_LINES || (!lines && body.eof === false)) throw Error()
        return { text: body.text, lines, more: body.eof === false }
      }
      const checked = await Promise.all(Array.from(candidates, ([path, kind]) => resolve(path, 'file', kind)))
      return { checked, unsafe: !!entity.entry && !entry, entry: entry && entry.join('/'), directory, page, base: base.join('/') }
    }

    /** 从 `list` 的返回里取出 entries 数组（信封 / 裸值都认）；取不到给 null。 */
    function unwrapEntries(raw) {
      const body = raw && raw.ok === true && raw.value ? raw.value : raw
      if (!body || typeof body !== 'object') return null
      const list = body.entries
      return Array.isArray(list) ? list : null
    }

    /**
     * 把 RemoteError / 异常翻成人话（not-found 要说清"下一步做什么"）
     * tried：提示语里要印出面板探测过的路径，否则用户会以为"sanji 没在写账本"，而真因可能是数据根配的不是 .sanji
     */
    function messageFor(error, t, tried) {
      const code = error && (error.code || error.name) ? String(error.code || error.name) : ''
      const message = error && error.message ? String(error.message) : String(error)
      if (tried && /not.?found|not.?text|absent|ENOENT|unknown.?workspace/i.test(code + ' ' + message)) {
        return t('panel.noSnapshot') + (tried && tried.length ? ' ｜ ' + t('panel.triedPaths') + tried.join(' / ') : '')
      }
      return t('panel.readFailed') + '：' + (code ? code + ' ' : '') + message
    }

    /**
     * 查「最近会话时间」
     * DSH 是权威来源（SessionSummary.updatedAt）；刻意不从快照读，会话时间随时在变，写进快照必然是旧的
     * ⇒ 每次拉快照时顺手查一次会话表
     * 永不抛：拿不到就返回空表 ⇒ 那一列显示 —，而不是让整个面板崩
     */
    async function readSessionTimes(ctx, sessionIds) {
      const out = new Map()
      const want = (sessionIds || []).filter(function (x) {
        return typeof x === 'string' && x !== ''
      })
      if (!want.length) return out
      try {
        const svc =
          (ctx.remote && ctx.remote.session) ||
          (typeof ctx.get === 'function' ? ctx.get('sessionController') : undefined)
        // 宿主面：`sessionController.list()` 是 `@Remote('list')`
        const list = svc && (svc.list || svc.listSessions)
        if (typeof list !== 'function') return out
        const res = await list.call(svc, {}, typeof AbortController === 'function' ? new AbortController().signal : undefined)
        // 同样是信封（RemoteResult）；两种形状都容忍
        const items = res && res.ok === false ? [] : (res && res.ok === true ? res.value : res) || {}
        const rows = items && items.items ? items.items : Array.isArray(items) ? items : []
        for (const row of rows) {
          if (!row) continue
          const id = row.sessionId || row.id
          // `updatedAt` 是 number（epoch ms，见 SessionSummary 声明）
          if (id && typeof row.updatedAt === 'number') out.set(String(id), row.updatedAt)
        }
      } catch (e) {
        /* 查不到就算了 —— 那一列显示 `—`，不让人看不到整个面板 */
      }
      return out
    }

    function openInSidebar(ctx, sessionId, relPath, t, workspace) {
      try {
        const svc = ctx.sidebarRight
        if (!svc || typeof svc.openResource !== 'function') return t('handoff.unavailable')
        if (!sessionId || relPath === '.') return t('detail.openFail')
        const { path, hostId } = locationOf(workspace, relPath)
        const encode = part => encodeURIComponent(part).replace(/%3A/gi, ':')
        const query = hostId ? '?host=' + encodeURIComponent(hostId) : ''
        const opened = svc.openResource(RESOURCE + encode(sessionId) + '/' + path.split('/').map(encode).join('/') + query)
        const outcome = value => value && value.ok === false ? t('detail.openFail') : null
        return opened && typeof opened.then === 'function' ? Promise.resolve(opened).then(outcome, () => t('detail.openFail')) : outcome(opened)
      } catch (e) {
        return t('detail.openFail') + '：' + (e && e.message ? String(e.message) : String(e))
      }
    }

    // 小工具
    function fmtAt(iso) {
      const s = String(iso || '')
      if (!s) return '—'
      const d = new Date(s)
      // ISO UTC 串转本地时区；解析不了（手改过的账本）就退回原纯文本形状，不编造。
      if (!isFinite(d.getTime())) return s.replace('T', ' ').replace(/\.\d+Z?$/, '').replace(/Z$/, '')
      const p = function (n) { return String(n).padStart(2, '0') }
      // 保留定宽 HH:MM:SS：features.test.ts 用 ^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$ 认这一列并靠字典序判「同一天内倒序」，丢秒会让那条判别力失效
      return (
        d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' +
        p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
      )
    }
    /** ISO → epoch ms（排序用；解析不了给 0）。 */
    function msOf(iso) {
      const v = Date.parse(String(iso || ''))
      return isFinite(v) ? v : 0
    }
    /** 认不出日期的那些（`groupOf` 把它们归到这一组）。 */
    const UNDATED = '（无日期）'
    /**
     * 屏（[id, 文案 key]，顺序即界面上从左到右的顺序）
     * 只此一处定义：切换条的渲染与测试的锚点都从它来，不要在渲染处就地写数组
     * 只有看板与时间线两屏，谱系与目录被判为冗余（理由见 Board 里屏模型那段说明），加屏/减屏只改这一处
     */
    const SCREENS = [
      ['board', 'view.board'],
      ['timeline', 'view.timeline'],
    ]
    /**
     * 年月 / 日两级分组（A5-d）
     * 从 id 里取（id 自带 YYYYMMDD），与目录形状同源，不依赖 createdAt（那个可能因为手改 yaml 而缺）
     * 必须校验月/日范围（只校验"是不是 8 位数字"不够）：id 是从目录名来的，而目录名可以被手改
     *   · 20261301-1（月误敲成 13）⇒ 归到 2026-13 组 ⇒ 2026-13 排在最新的位置 ⇒ 劫持了「默认只展开最新一组」
     *   · 20260230-1 ⇒ day = 2026-02-30，一个永远不存在的日期 ⇒ 会被当成"10 月里的一天"混进日分组
     *   ⇒ 范围不对就归入 UNDATED（"认不出"），不是猜一个看起来像日期的字符串
     */
    function groupOf(id) {
      const m = /^(\d{4})(\d{2})(\d{2})-/.exec(String(id || ''))
      if (!m) return { ym: UNDATED, day: '' }
      const y = Number(m[1])
      const mo = Number(m[2])
      const d = Number(m[3])
      // 月 1–12、日 1–当月天数（含闰年判断 —— 用现成的 daysInMonth）
      if (!(mo >= 1 && mo <= 12)) return { ym: UNDATED, day: '' }
      if (!(d >= 1 && d <= daysInMonth(y, mo))) return { ym: UNDATED, day: '' }
      return { ym: m[1] + '-' + m[2], day: m[1] + '-' + m[2] + '-' + m[3] }
    }
    /**
     * 分组的排序键 —— 恒按日期倒序，与「排序」选项解耦
     * 不能边遍历排好序的 rows 边建 Map ⇒ 那样组的先后由「排序」决定；sort === 'name' 时组顺序变成 2026-09 → 2026-08 → 2026-10，最新的 10 月被排到最后
     * 折叠（默认只展开最新一组）预设了组按时间倒序，组顺序跟着排序走时那个预设不成立，默认展开的那组就不是最新的
     * 两个形如 YYYY-MM / YYYY-MM-DD 的键都是零填充的 ⇒ 字符串比较即时间序
     * 「（无日期）」恒排最后 —— 它是"不知道"，不是"最早"；靠字符串比较会跑到最前（全角括号 （ U+FF08 > '2'），所以必须显式判
     */
    function cmpGroupDesc(a, b) {
      if (a === b) return 0
      if (a === UNDATED) return 1
      if (b === UNDATED) return -1
      return a < b ? 1 : -1
    }
    /**
     * 某年某月的天数（Date.UTC(y, m, 0) = 上个月的最后一天 ⇒ 就是这个月的长度）
     * groupOf 依赖它做月/日范围校验（20260230-1 这种不存在的日期要归入"认不出"，不许当成真日期）⇒ 它必须留在它唯一的调用者旁边，别挪走
     */
    function daysInMonth(y, m) {
      return new Date(Date.UTC(y, m, 0)).getUTCDate()
    }
    /**
     * 状态 → 人话
     * statusChip 不能硬编码 closed ? 'closed' : 'active'：字典里 stat.active（在做）/ stat.closed（已了结）本来就有，硬编码会让同一屏出现两种语言
     * 未知状态退化为原值，不猜、不吞（账本可能被手改）
     * t 拿不到时退到中文常量 —— 本文件的纪律是绝不 throw（组件抛错会让整个 slot 条目变空白）
     */
    function statusLabel(status, t) {
      const s = status === undefined || status === null ? '' : String(status)
      const tr =
        typeof t === 'function'
          ? t
          : function (key) {
              return Object.prototype.hasOwnProperty.call(ZH, key) ? ZH[key] : key
            }
      if (s === 'active') return tr('stat.active')
      if (s === 'closed') return tr('stat.closed')
      return s || '—'
    }

    function statusDot(status) {
      const closed = status === 'closed'
      return h('span', {
        'aria-hidden': 'true',
        style: {
          display: 'inline-block',
          width: 8,
          height: 8,
          borderRadius: 999,
          flex: 'none',
          background: closed ? token('state-idle-primary') : token('state-success-primary'),
        },
      })
    }
    /** 状态胶囊（色块 + 文字，比裸文字有层次 —— A8-b）。 */
    function statusChip(status, t) {
      const closed = status === 'closed'
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            // 必须 ≥12px（spec: entity-detail「Detail body text is at least 12px」，状态 chip 承载的是"这个实体在做还是已了结" = 内容）
            fontSize: 12,
            lineHeight: '18px',
            padding: '0 8px',
            borderRadius: 999,
            border: '1px solid ' + token('border-l1'),
            color: closed ? token('label-secondary') : token('state-success-primary'),
            whiteSpace: 'nowrap',
          },
        },
        statusDot(status),
        // 走翻译，不硬编码 closed ? 'closed' : 'active'
        statusLabel(status, t),
      )
    }
    function btn(label, onClick, title, primary, attrs) {
      return h(
        'button',
        {
          type: 'button',
          title: title || label,
          ...attrs,
          onClick: onClick,
          style: {
            fontSize: 12,
            lineHeight: '20px',
            height: 28,
            padding: '0 12px',
            cursor: 'pointer',
            color: primary ? ON_ACCENT : token('label-primary'),
            background: primary ? ACCENT : 'transparent',
            border: '1px solid ' + (primary ? 'transparent' : token('border-l1')),
            borderRadius: RADIUS_SM,
            whiteSpace: 'nowrap',
          },
        },
        label,
      )
    }
    function field(children, extra) {
      // 每段给 key：field() 收的是数组，而 React 对数组子元素要求唯一 key；不给会刷一条 Console 警告（不会崩，但会掩盖真问题）
      return h(
        'div',
        { style: Object.assign({ display: 'flex', flexDirection: 'column', gap: 6 }, extra || {}) },
        children.map(function (child, i) {
          if (child === null || child === undefined || child === false) return child
          if (React.isValidElement(child) && child.key !== null) return child
          return h('div', { key: 'f' + i }, child)
        }),
      )
    }
    function sectionTitle(text, anchor) {
      return h(
        'div',
        {
          // 机器可读锚点：按文本找段落会踩坑，新加的概览行「消费来源 N · 消费去向 M」以「消费来源」开头，量段工具 tools/measure-detail.mjs 会锚到那一行
          // anchor 与显示文本分开：有的标题后面拼了计数，计数一变锚点就失配 —— 而那是显示在变，不是段在变
          'data-sanji-section': anchor || text,
          style: {
            // 段标题要 13px / 600 / 主色：11px + uppercase + label-secondary 会让四个段标题逐字同规格，视觉上没有任何东西告诉眼睛"先看哪个"
            // 第二级 = 段标题（第一级 = 实体名 16px，第三级 = 正文 ≥12px）
            // 不要 uppercase 与字距：中文没有大小写，那两项只对混排的英文产生"全大写"的噪音
            fontSize: 13,
            fontWeight: 600,
            color: token('label-primary'),
            margin: '0 0 8px',
          },
        },
        text,
      )
    }

    /**
     * 事件类型 → 人话；不许把 init/mark/note 这些内部枚举直接上屏
     * mark 写「更新」不写「改状态」：sanji_update 走 mark 事件（mark.ts:209）却承载名称 / 入口 / 状态三类变更，
     * 写「改状态」会让改名字、改入口也显示成改状态，而那两件事根本没动状态
     * 未知类型退化为原值（账本可能被手改）
     */
    function eventLabel(type, t) {
      const s = String(type || '')
      if (s === 'init') return t('ev.init')
      if (s === 'mark') return t('ev.update')
      if (s === 'note') return t('ev.note')
      return s || '—'
    }
    /** note 的 kind → 人话。认不出时退化为原值（账本可能被手改，不许静默丢）。 */
    function noteKindLabel(kind, t) {
      const s = String(kind || '')
      if (s === 'goal') return t('nk.goal')
      if (s === 'decision') return t('nk.decision')
      if (s === 'wait') return t('nk.wait')
      if (s === 'progress') return t('nk.progress')
      return s
    }
    /** 数组用「、」连；标量原样；认不出形状的对象才退到 JSON（那时它是唯一可读的形式）。 */
    function fmtVal(v) {
      if (v === null || v === undefined) return ''
      if (Array.isArray(v)) {
        return v
          .map(fmtVal)
          .filter(function (s) {
            return s !== ''
          })
          .join('、')
      }
      if (typeof v === 'object') return JSON.stringify(v)
      return String(v)
    }
    /**
     * detail → 逐字段的「标签 + 值」对
     *
     * 不许把 JSON.stringify(ev.detail) 原样上屏，那会把内部数据结构抖出来（现场长这样）：
     * 认得的字段给人话，不认得的仍然显示（用 键：值），显示层不许静默丢数据（账本可能被手改、引擎将来可能加字段）
     *
     * 引擎的 mark 现在承载 sanji_update 的三类变更（mark.ts 的 detail.changes），
     * note 带 supersedes —— 这两样都认并摊成人话，
     * 否则面板上出现 changes：{"name":{"from":..,"to":..}} 与 operation：append 这种裸结构
     * （consume 已退役：legacy consume 事件保留在全量数据里，但不进入决策历史，也不在详情/活动流渲染）
     */
    function detailPairs(ev, t) {
      const type = String(ev.type || '')
      const d = ev.detail
      if (!d || typeof d !== 'object' || Array.isArray(d)) return []
      const used = Object.create(null)
      const out = []
      if (type === 'mark') {
        if (isPlainLedgerObject(d.changes)) {
          used.changes = true
          // changes 的值是 {from, to}；逐键摊成「名称：旧 → 新」，键顺序按 mark.ts 写入的顺序
          const labels = new Map([
            ['project', t('discovery.project')], ['scope', t('discovery.scope')],
            ['name', t('ev.name')], ['entry', t('ev.entry')], ['status', t('ev.status')],
          ])
          const order = [...labels.keys()]
          const keys = order
            .filter((k) => k in d.changes)
            .concat(Object.keys(d.changes).filter((k) => order.indexOf(k) < 0))
          for (const key of keys) {
            const pair = d.changes[key]
            const label = labels.get(key) || key
            // entry 的 null 表示「未指定」而不是「空串」，null 与 '' 上屏是两种意思
            const cell = function (v) {
              if (v === null) return t('ev.unset')
              if (key === 'status') return statusLabel(v, t)
              const s = fmtVal(v)
              return s === '' ? t('ev.unset') : s
            }
            const pairIsObj = isPlainLedgerObject(pair)
            out.push({
              k: 'changes.' + key,
              label: label,
              value: pairIsObj && ('from' in pair || 'to' in pair) ? cell(pair.from) + ' → ' + cell(pair.to) : fmtVal(pair),
            })
          }
        }
        if (d.status !== undefined) {
          used.status = true
          out.push({ k: 'status', label: t('ev.status'), value: statusLabel(d.status, t) })
        }
        if (d.reason !== undefined) {
          used.reason = true
          out.push({ k: 'reason', label: t('ev.reason'), value: fmtVal(d.reason) })
        }
      } else if (type === 'note') {
        // kind 翻成人话再上屏 —— 直接印 decision 就是内部枚举上屏
        if (d.kind !== undefined) {
          used.kind = true
          out.push({ k: 'kind', label: t('ev.kind'), value: noteKindLabel(d.kind, t) })
        }
        const origin = reviewKind(d)
        if (origin && origin !== 'unknown' && origin !== 'wait') {
          used.origin = true
          out.push({ k: 'origin', label: t('review.origin'), value: t('review.' + origin) })
        }
        if (d.text !== undefined) {
          used.text = true
          out.push({ k: 'text', label: t('ev.text'), value: fmtVal(d.text) })
        }
        if (d.supersedes !== undefined) {
          used.supersedes = true
          // 取代只是历史事实，不代表其余陈述已验证有效
          out.push({ k: 'supersedes', label: t('ev.supersedes'), value: fmtVal(d.supersedes) })
        }
      }
      // 剩下没认出来的字段：照常显示，不许静默丢
      for (const k of Object.keys(d)) {
        if (used[k]) continue
        out.push({ k: k, label: k, value: fmtVal(d[k]) })
      }
      return out
    }

    /** event_log 时间线（A3；全量）。 */
    /** 决策历史默认渲染的条数上限（只管渲染，不改数据：快照/账本仍全量）。 */
    const TIMELINE_VISIBLE = 20

    /** 展示/面板层的事件过滤：旧 consume 事件保留在全量数据中，但不是接手决定，不出现在决策历史或活动流。 */
    function decisionEvents(all) {
      return (all || []).filter(function (ev) {
        return String((ev && ev.type) || '') !== 'consume'
      })
    }

    function Timeline(props) {
      const t = props.t
      const all = props.events || []
      // 超长时默认收起，点「展开全部」才铺满；events 数组本身一个字节不动
      //（view.ts 裁定「全部事件、全量、不截断」指的是数据源，不是 DOM 行数）
      const [showAll, setShowAll] = React.useState(false)
      /**
       * 决策历史只留真的决策：建立、状态/元数据更新、陈述（note）。
       * 旧 consume 事件只保留在全量 events / eventCounts 数据里，不再作为接手决定展示。
       * 过滤放在渲染处而不是数据层：events 仍是全量账本视图。
       */
      const events = decisionEvents(all)
      if (!events.length) {
        return h('div', { style: { fontSize: 12, color: token('label-secondary') } }, t('detail.noEvents'))
      }
      const hidden = !showAll && events.length > TIMELINE_VISIBLE ? events.length - TIMELINE_VISIBLE : 0
      const shown = hidden > 0 ? events.slice(events.length - TIMELINE_VISIBLE) : events
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 0 } },
        hidden > 0
          ? h(
              'button',
              {
                type: 'button',
                onClick: function () { setShowAll(true) },
                style: {
                  alignSelf: 'flex-start',
                  marginBottom: 8,
                  padding: '4px 10px',
                  fontSize: 12,
                  cursor: 'pointer',
                  borderRadius: RADIUS_SM,
                  border: '1px solid ' + token('border-l1'),
                  background: token('bg-layer-2'),
                  color: token('label-secondary'),
                },
              },
              '展开全部（还有 ' + hidden + ' 条）',
            )
          : null,
        shown.map(function (ev, i) {
          const last = i === shown.length - 1
          const type = String(ev.type || '')
          const color =
            type === 'init'
              ? token('state-success-primary')
              : type === 'mark'
                ? token('state-warn-primary')
                : type === 'note'
                  ? token('state-idle-primary')
                  : ACCENT
          const pairs = detailPairs(ev, t)
          return h(
            'div',
            { key: i, style: { display: 'flex', gap: 10, alignItems: 'stretch' } },
            // 左侧：点 + 竖线（时间线的"线"）
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', width: 12, flex: 'none' } },
              h('span', {
                'aria-hidden': 'true',
                style: { width: 8, height: 8, borderRadius: 999, background: color, marginTop: 5, flex: 'none' },
              }),
              last
                ? null
                : h('span', {
                    'aria-hidden': 'true',
                    style: { width: 1, flex: 1, background: token('border-l1'), minHeight: 8 },
                  }),
            ),
            // 右侧：内容
            h(
              'div',
              { style: { paddingBottom: last ? 0 : 10, minWidth: 0, flex: 1 } },
              h(
                'div',
                { style: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' } },
                // 事件名走人话，不写裸 init / consume / mark
                h('span', { style: { fontSize: 12, fontWeight: 500 } }, eventLabel(type, t)),
                // 时间必须 ≥12px（时间线里的时间就是内容本身）
                h('span', { style: { fontSize: 12, color: token('label-secondary') } }, fmtAt(ev.at)),
              ),
              // 逐字段人话，不是 JSON.stringify(ev.detail)
              pairs.length
                ? h(
                    'div',
                    { style: { marginTop: 2, display: 'flex', flexDirection: 'column', gap: 1 } },
                    pairs.map(function (p) {
                      return h(
                        'div',
                        { key: p.k, style: { fontSize: 12, wordBreak: 'break-word' } },
                        h('span', { style: { color: token('label-secondary') } }, p.label + '：'),
                        h('span', null, p.value),
                      )
                    }),
                  )
                : null,
            ),
          )
        }),
      )
    }

    /**
     * 全局时间线 / 活动流
     *
     * 要什么：整个数据根的时间线 —— 哪天建了哪些、改了什么、记了什么
     * 做法：纯前端聚合，把所有实体的 events 拉平、按 at 倒序，数据本来就够
     * 视图切换而不是看板底下一块：右栏只有 ~420px，把事件堆在下面会变成"滑不到底的一页"，两块都看不清
     * 分组按"天"（不是平坦的一长条），与看板的年月/日两级同构；这里只有一级（天），事件已经是"最近发生的在前"，再套两级折叠是多余的点击
     * 受筛选影响：时间线只显示当前筛选留下的实体的事件，看不到那个实体，就不该看到它的活动
     * 消费事件已退役：全量 events 仍保留旧 consume 数据，活动流只展示 decisionEvents 留下的决策类事件
     * 命名叫 feed（活动流），不许叫 flow：设计里 sanji 没有 flow / stage / advance / 门禁 / 挂起那套流水线机制，boundaries.test.ts 的 V4 按 /\b(current_step|flow|stage|advance|…)\b/i 在全部源码里守这条边界（连 packages/ui 一起扫），用 flow.* 会被判红
     */
    function GlobalFeed(props) {
      const t = props.t
      const rows = props.rows || []
      if (!rows.length) {
        return h(
          'div',
          { style: { fontSize: 12, color: token('label-secondary'), padding: '24px 0', textAlign: 'center' } },
          t('feed.empty'),
        )
      }
      // 天 → 该天的事件（倒序：最近的天在前）
      const byDay = new Map()
      for (const r of rows) {
        const day = String(r.at || '').slice(0, 10) || UNDATED
        if (!byDay.has(day)) byDay.set(day, [])
        byDay.get(day).push(r)
      }
      const days = [...byDay.keys()].sort(cmpGroupDesc)

      return h(
        'div',
        { 'data-sanji-feed': String(rows.length), style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        days.map(function (day) {
          const list = byDay.get(day)
          return h(
            'div',
            { key: day, 'data-sanji-feed-day': day, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
            // 天的标题（与看板同形：日期 + 计数）
            h(
              'div',
              { style: { display: 'flex', alignItems: 'baseline', gap: 6 } },
              h('span', { style: { fontSize: 12, fontWeight: 500 } }, day),
              h('span', { style: { fontSize: 10, color: token('label-tertiary') } }, list.length + ' ' + t('feed.count')),
            ),
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 0, paddingLeft: 2 } },
              list.map(function (r, i) {
                const last = i === list.length - 1
                return h(
                  'div',
                  { key: String(r.id) + '#' + String(r.at) + '#' + i, style: { display: 'flex', gap: 8, alignItems: 'stretch' } },
                  // 左侧的线与点（与 Timeline 同形 —— 同一套视觉语言）
                  h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', width: 10, flex: 'none' } },
                    h('span', {
                      'aria-hidden': 'true',
                      style: { width: 7, height: 7, borderRadius: 999, background: r.color, marginTop: 6, flex: 'none' },
                    }),
                    last
                      ? null
                      : h('span', { 'aria-hidden': 'true', style: { width: 1, flex: 1, background: token('border-l1'), minHeight: 6 } }),
                  ),
                  h(
                    'div',
                    { style: { paddingBottom: last ? 0 : 8, minWidth: 0, flex: 1 } },
                    h(
                      'div',
                      { style: { display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' } },
                      h('span', { style: { fontSize: 12, fontWeight: 500 } }, eventLabel(r.type, t)),
                      // 哪个实体 —— 全局流与单实体时间线的关键差别就是这个
                      h(
                        'span',
                        { style: { fontSize: 11, color: token('label-primary'), minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } },
                        r.name || r.id,
                      ),
                      h('span', { style: { fontSize: 10, color: token('label-tertiary') } }, fmtAt(r.at)),
                    ),
                    // 认得的字段给人话（复用 detailPairs，不另写一份）
                    r.pairs.length
                      ? h(
                          'div',
                          { style: { marginTop: 1, display: 'flex', flexDirection: 'column', gap: 1 } },
                          r.pairs.map(function (p) {
                            return h(
                              'div',
                              { key: p.k, style: { fontSize: 11, wordBreak: 'break-word' } },
                              h('span', { style: { color: token('label-secondary') } }, p.label + '：'),
                              h('span', null, p.value),
                            )
                          }),
                        )
                      : null,
                  ),
                )
              }),
            ),
          )
        }),
      )
    }

    /**
     * 入口指针（接手第一眼要看的东西）
     *
     * 指针来自账本，不等于文件存在。资料区另按当前会话能列出的文件提供动作。
     * null（未指定）与有值必须分开表达，省略会让「有入口但没显示」与「根本没入口」看起来一样
     */
    function entryText(entry, t) {
      return entry === null || entry === undefined || entry === '' ? t('detail.entryNone') : String(entry)
    }

    const readerBar = { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0 }
    const readerLabel = { fontSize: 12, color: token('label-secondary'), overflowWrap: 'anywhere' }

    async function readerRows(source, folder, query, signal) {
      const queue = [query ? '' : folder]
      const rows = []
      let partial = false
      for (let i = 0; i < queue.length; i++) {
        if (signal.aborted) return null
        const dir = queue[i]
        const listing = await source.directory(dir)
        if (!listing) {
          if (!i) throw Error()
          partial = true
          continue
        }
        partial ||= listing.truncated
        for (const item of listing.entries) {
          const path = dir ? dir + '/' + item.name : item.name
          const directory = item.type === 'directory'
          if (query && directory) {
            if (queue.length < 64) queue.push(path)
            else partial = true
          } else if (!query || path.toLowerCase().includes(query)) {
            rows.push({ path, directory, label: query ? path : item.name })
            if (rows.length === 2000) return { rows, partial: true }
          }
        }
      }
      rows.sort((a, b) => Number(b.directory) - Number(a.directory) || a.label.localeCompare(b.label, undefined, { numeric: true }))
      return { rows, partial }
    }

    function conversationQuote(ctx, sessionId, workspace) {
      if (!sessionId || !workspace) return
      const binding = ctx.sessions?.binding(sessionId)
      if (!binding) return
      return text => {
        if (ctx.sessions.binding(sessionId) !== binding) return false
        const read = key => binding.session.projections.faceOf(key).getSnapshot()
        const active = workspaceOf(read('workingDirectory'), read('workingDirectoryHost'), read('sanjiDataRoot'))
        if (active?.cwd !== workspace.cwd || active.hostId !== workspace.hostId || active.dataRoot !== workspace.dataRoot) return false
        const input = ctx.conversation.input.for(binding.ctx)
        return input.canInsertReferences() && input.insertQuote(text)
      }
    }

    function ReferenceActions({ discussion, event, file, offset }) {
      const { t, entity, workspace, named, quote } = discussion
      const [notice, setNotice] = React.useState('')
      const root = locationOf(workspace, workspace.dataRoot)
      const lines = [
        'Sanji · ' + t('review.entity') + ' ' + entity.id + ' · ' + String(entity.name).replace(/\s+/g, ' '),
        t('review.root') + ' ' + (root.hostId ? '[' + root.hostId + '] ' : '') + root.path,
        named ? t('review.legacy') + ' · ' + entity.namedDir + ' (--named)' : t('review.source'),
      ]
      if (event?.id) {
        const excerpt = String(event.detail.text || '').replace(/\s+/g, ' ').trim()
        lines.push(t('review.event') + ' ' + event.id)
        if (excerpt) lines.push(t('review.excerpt') + ' · ' + excerpt.slice(0, 120) + (excerpt.length > 120 ? '…' : ''))
      }
      if (file) lines.push(t('review.file') + ' ' + file + ':' + offset)
      const reference = lines.join('\n')
      async function copy() {
        try {
          await window.navigator.clipboard.writeText(reference)
          setNotice('copied')
        } catch { setNotice('manual') }
      }
      function insert() {
        try { if (quote(reference) === true) return setNotice('quoted') } catch {}
        setNotice('unavailable')
      }
      return h('div', { style: readerBar },
        quote ? btn(t('review.quote'), insert, reference, true, { 'data-sanji-quote': '' }) : null,
        btn(t('review.copy'), copy, reference, false, { 'data-sanji-copy': '' }),
        notice ? h('span', { role: 'status', style: readerLabel }, t('review.' + notice)) : null,
        notice === 'manual' ? h('textarea', { readOnly: true, value: reference, rows: 4,
          'aria-label': t('review.manual'), onFocus: e => e.target.select(), style: { width: '100%', fontSize: 12, color: 'inherit', background: 'transparent' } }) : null,
      )
    }

    function markdownPreview(text, t) {
      const labels = { code: { copyLabel: t('review.copyCode'), copiedLabel: t('review.copied') }, footnotes: t('review.footnotes') }
      const render = (value, key) => h(MarkdownText, { key, text: value, omitHtml: true, labels })
      if (!text.includes('![')) return render(text, 0)

      // 宿主会直接加载远程图片。围栏代码独立渲染，其他含图片标记的行保留原文。
      const lines = text.split(/\r\n?|\n/)
      const parts = []
      let start = 0
      for (let i = 0; i < lines.length; i++) {
        const fence = /^ {0,3}(`{3,}(?!`)(?=[^`]*$)|~{3,})/.exec(lines[i])?.[1]
        if (!fence && !lines[i].includes('![')) continue
        if (start < i) parts.push(render(lines.slice(start, i).join('\n'), start))
        if (fence) {
          const first = i
          while (++i < lines.length) {
            const end = /^ {0,3}(`+|~+)[ \t]*$/.exec(lines[i])
            if (end?.[1].startsWith(fence)) break
          }
          parts.push(render(lines.slice(first, i + 1).join('\n'), first))
        } else {
          parts.push(h('div', { key: i, style: { whiteSpace: 'pre-wrap' } }, lines[i]))
        }
        start = i + 1
      }
      if (start < lines.length) parts.push(render(lines.slice(start).join('\n'), start))
      return parts
    }

    function ReaderPage({ t, source, path, back, openFile, discussion, event }) {
      const [preview, setPreview] = React.useState(true)
      const markdown = MarkdownText && /\.(md|markdown)$/i.test(path)
      const [offsets, setOffsets] = React.useState([1])
      const offset = offsets[offsets.length - 1]
      const [loaded, setLoaded] = React.useState(null)
      const page = loaded?.source === source && loaded.path === path && loaded.offset === offset ? loaded.page : null
      const [notice, setNotice] = React.useState('')
      React.useEffect(() => {
        const ctl = new AbortController()
        const accept = page => { if (!ctl.signal.aborted) setLoaded({ source, path, offset, page }) }
        source.page(path, offset, ctl.signal).then(
          accept,
          err => {
            const error = err?.code === 'workspace-file/not-text' ? 'notText' :
              err?.code === 'workspace-file/too-large' ? 'large' : 'error'
            accept({ error })
          },
        )
        return () => ctl.abort()
      }, [source, path, offset])
      async function open() {
        try {
          setNotice((await openFile(source.base + '/' + path, t)) || '')
        } catch { setNotice(t('detail.openFail')) }
      }
      return h('section', { 'data-sanji-reader': path, 'aria-label': path, style: { display: 'grid', minWidth: 0, gap: 6 } },
        h('div', { style: readerBar },
          btn(t('reader.back'), back, null, false, { autoFocus: true }),
          h('strong', { style: { flex: '1 1 120px', minWidth: 0, fontSize: 13, overflowWrap: 'anywhere' } }, path),
          markdown && page?.lines ? btn(t(preview ? 'review.raw' : 'review.render'), () => setPreview(!preview)) : null,
          !event || page?.lines ? btn(t('reader.open'), open) : null,
        ),
        notice ? h('div', { role: 'status', style: readerLabel }, notice) : null,
        !page || page.error || !page.lines ? h('div', { role: 'status', style: readerLabel },
          !page ? t('panel.loading') : t('reader.' + (page.error || 'noText'))) :
          markdown && preview ? h('div', { 'data-sanji-preview': path, tabIndex: 0, style: {
            padding: 10, maxHeight: '45vh', overflow: 'auto', minWidth: 0, background: token('bg-layer-2'),
            borderRadius: RADIUS_SM, overflowWrap: 'anywhere', userSelect: 'text' } },
            markdownPreview(page.text, t)) :
          h('pre', { key: offset, tabIndex: 0, style: { margin: 0, padding: 10, maxHeight: '45vh', overflow: 'auto',
            fontSize: 13, lineHeight: 1.65, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', tabSize: 4, userSelect: 'text',
            background: token('bg-layer-2'), borderRadius: RADIUS_SM, minWidth: 0 } }, page.text),
        page?.lines > 0 && !page.error && discussion ? h(ReferenceActions, { key: path + offset, discussion, event, file: path, offset }) : null,
        (offset > 1 || page?.more) ? h('div', { style: readerBar },
          offset > 1 ? btn(t('reader.previous'), () => setOffsets(offsets.slice(0, -1))) : null,
          page?.lines ? h('span', { style: readerLabel }, t('reader.lines').replace('{range}', offset + '–' + (offset + page.lines - 1))) : null,
          page?.more ? btn(t('reader.next'), () => setOffsets([...offsets, offset + page.lines])) : null,
        ) : null,
      )
    }

    function ReaderBrowser({ t, source, openFile, discussion }) {
      const [folder, setFolder] = React.useState('')
      const [file, setFile] = React.useState('')
      const [input, setInput] = React.useState('')
      const [limit, setLimit] = React.useState(60)
      const [result, setResult] = React.useState(null)
      const selection = React.useRef(null)
      const query = input.trim().toLowerCase()
      React.useEffect(() => {
        const ctl = new AbortController()
        setResult(null)
        setLimit(60)
        const load = () => readerRows(source, folder, query, ctl.signal).then(
          rows => { if (!ctl.signal.aborted) setResult(rows) },
          () => { if (!ctl.signal.aborted) setResult({ failed: true }) },
        )
        const timer = query ? setTimeout(load, 150) : null
        if (!query) load()
        return () => { ctl.abort(); clearTimeout(timer) }
      }, [source, folder, query])
      if (file) return h(ReaderPage, { t, source, path: file, openFile, discussion, back: () => setFile('') })
      const rows = result?.rows || []
      const status = !result ? 'panel.loading' : result.failed ? 'reader.failed' : result.partial ? 'reader.partial' :
        rows.length ? '' : query ? 'reader.none' : 'reader.empty'
      return h('section', { 'data-sanji-files': folder, 'aria-label': t('reader.title'), style: { minWidth: 0, display: 'grid', gap: 6 } },
        h('div', { style: readerBar },
          h('strong', { style: { fontSize: 13 } }, t('reader.title')),
          h('input', { type: 'search', value: input, placeholder: t('reader.find'), 'aria-label': t('reader.find'),
            onChange: e => setInput(e.target.value), style: { minWidth: 0, flex: '1 1 175px', height: 28, boxSizing: 'border-box',
              fontSize: 12, padding: '0 8px', color: 'inherit', background: 'transparent', border: '1px solid ' + token('border-l1'), borderRadius: RADIUS_SM } }),
          input ? btn(t('reader.clear'), () => setInput('')) : null,
        ),
        folder && !query ? h('div', { style: readerBar },
          btn(t('reader.up'), () => setFolder(folder.split('/').slice(0, -1).join('/'))),
          folder.includes('/') ? btn(t('reader.root'), () => setFolder('')) : null,
          h('span', { style: readerLabel }, folder + '/'),
        ) : null,
        status ? h('div', { role: 'status', style: readerLabel }, t(status)) : null,
        rows.length ? h('div', { key: folder + '/' + query, style: { maxHeight: 210, overflow: 'auto', minWidth: 0,
          border: '1px solid ' + token('border-l1'), borderRadius: RADIUS_SM } },
          rows.slice(0, limit).map(row => h('button', {
            key: row.path, type: 'button', title: row.path, 'data-sanji-file': row.path,
            onClick: e => {
              if (row.directory) return setFolder(row.path)
              selection.current = { path: row.path, scrollTop: e.currentTarget.parentElement.scrollTop }
              setFile(row.path)
            },
            ref: button => {
              if (button && selection.current?.path === row.path) {
                button.parentElement.scrollTop = selection.current.scrollTop
                button.focus({ preventScroll: true })
                selection.current = null
              }
            },
            style: { display: 'block', width: '100%', padding: '5px 8px', fontSize: 13, textAlign: 'left',
              color: row.directory ? token('label-primary') : ACCENT, fontWeight: row.directory ? 600 : 400,
              border: 0, cursor: 'pointer', overflowWrap: 'anywhere', whiteSpace: 'normal' },
          }, row.directory ? '› ' + row.label + '/' : row.label)),
          rows.length > limit ? btn(t('reader.more'), () => setLimit(limit + 60)) : null,
        ) : null,
      )
    }

    function reviewKind(detail) {
      const { kind, origin } = detail
      if (kind === 'decision') return ['user', 'ai', 'project'].includes(origin) ? origin : 'unknown'
      if (kind === 'wait') return 'wait'
      if (kind === 'progress' && ['feedback', 'assumption'].includes(origin)) return origin
    }

    function reviewNotes(events) {
      const notes = new Map()
      for (const event of events || []) {
        if (event?.type !== 'note' || !isPlainLedgerObject(event.detail)) continue
        const row = { event, kind: reviewKind(event.detail), earlier: [], later: [] }
        if (Array.isArray(event.detail.supersedes)) {
          for (const id of event.detail.supersedes) {
            const previous = notes.get(id)
            if (previous) {
              previous.later.push(event)
              row.earlier.push(previous.event)
            }
          }
        }
        notes.set(event.id || row, row)
      }
      const rows = Array.from(notes.values()).filter(row => row.kind).reverse()
      const pending = rows.filter(row => !row.later.length && (row.kind === 'assumption' || row.kind === 'wait'))
      return { rows, pending }
    }

    function reviewPaths(text) {
      const paths = new Set()
      for (const match of text.matchAll(/`((?:docs|research)\/[^`\r\n]+?\.md)`/gi)) {
        if (safeParts(match[1])?.join('/') === match[1]) paths.add(match[1])
      }
      return paths
    }

    function ReviewList({ discussion, review, filter, setFilter, source, openFile }) {
      const { t } = discussion
      const [query, setQuery] = React.useState('')
      const [limit, setLimit] = React.useState(TIMELINE_VISIBLE)
      const [selected, preview] = React.useState(null)
      const current = selected && review.rows.find(row => row.event.id === selected.eventId)?.event
      const valid = current && reviewPaths(String(current.detail.text || '')).has(selected.path)
      React.useEffect(() => {
        if (selected && !valid) preview(null)
      }, [selected, valid])
      if (valid) {
        const back = () => preview(null)
        if (!source?.page) return h('div', { role: 'status', style: readerBar },
          btn(t('reader.back'), back), t(source ? 'reader.error' : 'panel.loading'))
        return h(ReaderPage, { t, source, path: selected.path, event: current, openFile, back,
          discussion: source.entity === discussion.entity ? discussion : null })
      }
      const terms = query.trim().toLowerCase().split(/\s+/)
      const counts = { all: review.rows.length, pending: review.pending.length }
      const visible = []
      for (const row of review.rows) {
        const { event, kind, later } = row
        const groups = ['all']
        if (later.length) groups.push('replaced')
        else {
          groups.push('current', kind)
          if (event.detail.kind === 'decision') groups.push('decision')
          if (kind === 'assumption' || kind === 'wait') groups.push('pending')
        }
        for (const key of groups) if (key !== 'all' && key !== 'pending') counts[key] = (counts[key] || 0) + 1
        if (!groups.includes(filter)) continue
        const text = (event.id + ' ' + event.detail.text).toLowerCase()
        if (terms.every(term => text.includes(term))) visible.push(row)
      }
      const choices = ['current', 'pending', 'decision', 'user', 'feedback', 'ai', 'project', 'unknown', 'replaced', 'all']
      const control = { boxSizing: 'border-box', height: 30, padding: '0 8px', minWidth: 0, fontSize: 12,
        color: token('label-primary'), background: token('bg-layer-1'), borderRadius: RADIUS_SM, border: '1px solid ' + token('border-l1') }
      function related(event, label) {
        return h('details', { key: label + event.id, style: { fontSize: 12 } },
          h('summary', { style: { cursor: 'pointer', color: token('label-secondary') } },
            t('review.' + label) + ' · ' + fmtAt(event.at) + ' · ' + String(event.detail.text || '').slice(0, 46)),
          h('div', { style: { whiteSpace: 'pre-wrap', userSelect: 'text', margin: '6px 0' } }, event.detail.text && String(event.detail.text)),
          event.id ? h(ReferenceActions, { discussion, event }) : null,
        )
      }
      function card({ event, kind, earlier, later }, index) {
        const text = String(event.detail.text || '')
        const paths = event.id ? reviewPaths(text) : []
        return h('article', { key: event.id || index, 'data-sanji-note': event.id || '', style: {
          display: 'grid', minWidth: 0, gap: 8, padding: 12, overflowWrap: 'anywhere', borderRadius: RADIUS_CARD,
          border: '1px solid ' + token('border-l1'), background: token('bg-layer-2') } },
          h('div', { style: readerBar },
            h('strong', { style: { fontSize: 12, color: later.length ? token('label-secondary') : ACCENT } }, t('review.' + kind)),
            later.length ? h('span', { style: readerLabel }, t('review.replaced')) : null,
            h('time', { title: String(event.id), style: { ...readerLabel, marginLeft: 'auto' } }, fmtAt(event.at)),
          ),
          h('div', { style: { fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap', userSelect: 'text' } }, text),
          Array.from(paths, path => h('button', { key: path, type: 'button', onClick: () => preview({ path, eventId: event.id }),
            style: { fontSize: 12, textAlign: 'left', background: 'transparent', color: ACCENT, border: 0,
              padding: 0, cursor: 'pointer', overflowWrap: 'anywhere' } }, t('review.preview') + ' · ' + path)),
          event.id ? h(ReferenceActions, { discussion, event }) : null,
          earlier.map(e => related(e, 'earlier')), later.map(e => related(e, 'later')),
        )
      }
      return h('section', { 'data-sanji-review': filter, 'aria-label': t('review.title'), style: { display: 'grid', gap: 8, minWidth: 0 } },
        h('div', { style: readerBar },
          h('select', { style: control, value: filter, 'aria-label': t('review.filter'),
            onChange: e => { setFilter(e.target.value); setLimit(TIMELINE_VISIBLE) } },
            choices.map(key => h('option', { value: key, key }, t('review.' + key) + ' · ' + (counts[key] || 0)))),
          h('input', { type: 'search', value: query, 'aria-label': t('review.search'), placeholder: t('review.search'),
            style: { ...control, flex: '1 1 160px' }, onChange: e => { setQuery(e.target.value); setLimit(TIMELINE_VISIBLE) } }),
        ),
        filter === 'pending' && review.pending.length ? h('div', { style: readerLabel }, t('review.check')) : null,
        !visible.length ? h('div', { role: 'status', style: readerLabel }, t('review.none')) : null,
        visible.slice(0, limit).map(card),
        visible.length > limit ? btn(t('review.more'), () => setLimit(limit + TIMELINE_VISIBLE)) : null,
      )
    }

    function Materials(props) {
      const { t, entity, root, named, lookup, openFile } = props
      const [result, setResult] = React.useState(null)
      const [notice, setNotice] = React.useState('')
      const reader = React.useRef(lookup)
      reader.current = lookup
      React.useEffect(() => {
        let active = true
        const ctl = typeof AbortController === 'function' ? new AbortController() : null
        setNotice('')
        Promise.resolve().then(() => reader.current(root, entity, named, ctl && ctl.signal)).then(
          r => { if (active) setResult({ ...r, entity }) },
          () => { if (active) setResult({ failed: true }) },
        )
        return () => { active = false; if (ctl) ctl.abort() }
      }, [root, entity, named])
      const checked = result && result.checked || []
      const files = checked.filter(f => f.state === 'file')
      const unreadable = checked.some(f => f.state === 'unreadable')
      const note = !result ? 'loading' : files.length ? (unreadable ? 'partial' : '') : (result.failed || unreadable ? 'failed' : 'empty')
      async function open(address) {
        try {
          setNotice((await openFile(address, t)) || '')
        } catch { setNotice(t('detail.openFail')) }
      }
      if (props.filter) return h(ReviewList, { ...props, key: props.navigation, source: result })
      return h('section', { 'aria-label': t('handoff.title'), style: { display: 'grid', gap: 6, minWidth: 0 } },
        h('strong', { style: { fontSize: 13 } }, t('handoff.title')),
        props.children,
        files.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, files.map(f =>
          btn(t('handoff.' + f.kind) + ' ↗', () => open(f.address), t('handoff.external') + ' · ' + f.path, false, { key: f.path, 'data-sanji-material': f.path, 'aria-label': t('handoff.' + f.kind) + ' · ' + t('handoff.external') + ' · ' + f.path }),
        )) : null,
        h('div', { role: 'status', style: { fontSize: 12, color: token('label-secondary'), overflowWrap: 'anywhere' } },
          [note && t('handoff.' + note), result && result.unsafe && t('handoff.unsafe'),
            result && checked.some(f => f.path === result.entry && f.state === 'absent') && t('handoff.missing'), notice].filter(Boolean).join(' ')),
        result?.directory ? h(ReaderBrowser, { t, source: result, openFile, discussion: props.discussion }) : null,
      )
    }

    /** 一个实体的详情（接手资料 / 决策历史 / 元数据）。 */
    function EntityDetail(props) {
      const t = props.t
      const e = props.entity
      const [filter, setFilter] = React.useState('')
      const [navigation, setNavigation] = React.useState(0)
      function navigate(key) {
        setNavigation(n => n + 1)
        setFilter(key)
      }
      const review = props.review
      const discussion = { t, entity: e, named: props.named, workspace: props.workspace, quote: props.quote }
      if (!e) return null
      return h(
        'div',
        {
          // 详情是选中卡片的下一个兄弟节点，落在同一个网格里，要横跨整行（1 / -1）—— 否则它会挤进半满的那一行
          // 网格是 repeat(auto-fill, minmax(200px,1fr)) ⇒ 一个跨全列的项塞不进剩下的空格 ⇒ 必然落到下一行
          // 命名行/列号在 jsdom 里也读得回来，但读得回来 ≠ 真的换行 —— 网格怎么排是布局引擎的事；结构断言放 defects.test.ts，几何断言放 cssvalid.test.ts 用真浏览器量
          // jsdom 不做布局，getBoundingClientRect() 恒返回 0 ⇒ 在那儿判"在下方"是 0 >= 0，恒真的假断言
          'data-sanji-detail': e.id,
          style: {
            minWidth: 0,
            // 网格已经有 8px 的 gap ⇒ 这里不加 margin（12px 那种距离是给"详情独立在网格之外"的结构用的）
            gridColumn: '1 / -1',
            padding: 16,
            borderRadius: RADIUS_CARD,
            background: token('bg-layer-1'),
            border: '1px solid ' + token('border-l1'),
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          },
        },
        // 头：名字（一级：16px 加粗）+ 状态
        // 必须立三级：名字 16px/600、段标题 13px/600、正文 ≥12px，否则眼睛拿不到"先看哪个"的线索
        // id 不挨着名字（它降为最底部的元数据）—— 见下面 foot
        h(
          'div',
          { style: { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' } },
          h('span', { title: String(e.name), style: { fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em', overflowWrap: 'anywhere', minWidth: 0 } }, e.name),
          statusChip(e.status, t),
        ),
        (e.project || e.scope) ? h('dl', { style: { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '4px 8px', margin: 0, fontSize: 12 } },
          ['project', 'scope'].filter(k => e[k]).flatMap(k => [
            h('dt', { key: k, style: { color: token('label-secondary') } }, t('discovery.' + k)),
            h('dd', { key: k + '-v', style: { margin: 0, overflowWrap: 'anywhere' } }, e[k]),
          ]),
        ) : null,
        h('div', { style: readerBar },
          btn(t('review.materials'), () => navigate(''), null, !filter, { 'aria-pressed': !filter, 'data-sanji-materials': '' }),
          btn(t('review.title'), () => navigate('current'), null, !!filter && filter !== 'pending',
            { 'aria-pressed': !!filter && filter !== 'pending', 'data-sanji-plans': '' }),
          review.pending.length ? btn(t('review.pending') + ' · ' + review.pending.length, () => navigate('pending'), null,
            filter === 'pending', { 'aria-pressed': filter === 'pending', 'data-sanji-pending': '' }) : null,
        ),
        h(Materials, { ...props, discussion, filter, setFilter, navigation },
          h('div', { 'data-sanji-entry': e.id, style: { display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 12 } },
            h('span', { style: { color: token('label-secondary') } }, t('detail.entry') + '：'),
            h('code', { title: e.entry || '', style: { minWidth: 0, overflowWrap: 'anywhere', color: e.entry ? token('label-primary') : token('label-tertiary') } }, entryText(e.entry, t)),
          ),
        ),
        !filter && field([
          sectionTitle(
            t('detail.timeline') + '（' + decisionEvents(e.events).length + ' ' + t('events.more') + '）',
            // 锚点用不含计数的那个词（计数是显示，会变）
            t('detail.timeline'),
          ),
          h(Timeline, { key: 'tl', t: t, events: e.events }),
        ]),
        // 元数据降权：id / 创建 / 最后活动 缩成一行弱色小字，移到最底部，不该与决策历史同权
        //
        // 同一屏里同一个时刻只印一次（spec: entity-detail「The same timestamp is not repeated within one screen」）
        // 创建就是 init 事件的 at、最后活动就是 event_log 末条的 at，决策历史里已经印过 ⇒ 判据是「已经在决策历史里出现过就不重复」
        // 但它们并非总是冗余：一个实体的 init 可能已被过滤掉，或者未来出现「没有事件的实体」——那时元数据是唯一说得出时间的地方
        (function () {
          // 决策历史实际会渲染的那些事件（与 Timeline 的过滤同一套判据）
          const shown = decisionEvents(e.events)
          const shownAt = new Set(
            shown.map(function (ev) {
              return String((ev && ev.at) || '')
            }),
          )
          const metaChildren = [h('code', { key: 'id', style: { fontSize: 11.5 } }, e.id)]
          if (!shownAt.has(String(e.createdAt || ''))) {
            metaChildren.push(h('span', { key: 'created' }, t('col.created') + ' ' + fmtAt(e.createdAt)))
          }
          if (!shownAt.has(String(e.lastActiveAt || ''))) {
            metaChildren.push(h('span', { key: 'active' }, t('col.lastActive') + ' ' + fmtAt(e.lastActiveAt)))
          }
          return h(
            'div',
            {
              'data-sanji-detail-meta': e.id,
              style: {
                display: 'flex',
                gap: 14,
                flexWrap: 'wrap',
                marginTop: 18,
                paddingTop: 12,
                borderTop: '1px solid ' + token('border-l2'),
                fontSize: 11.5,
                color: token('label-tertiary'),
              },
            },
            metaChildren,
          )
        })(),
      )
    }

    /** 一个实体卡片（看板里的一项）。 */
    function EntityCard(props) {
      const t = props.t
      const e = props.entity
      const selected = props.selected
      function excerpt(value) {
        if (!props.query || typeof value !== 'string' || value.length < 23) return value
        const text = value.normalize('NFKC').trim().replace(/\s+/g, ' ')
        const field = text.toLowerCase()
        const hit = props.query.split(' ').find(term => field.includes(term))
        if (!hit) return value
        const index = field.indexOf(hit)
        if (index < 8) return value
        const start = index - 4
        return '…' + text.slice(start)
      }
      function metadata(label, value) {
        if (!value) return null
        return h('span', { style: { display: 'flex', gap: 5, minWidth: 0, fontSize: 12, lineHeight: '16px' } },
          h('span', { style: { flex: 'none', color: token('label-secondary') } }, label + '：'),
          h('span', { title: value, style: { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' } }, excerpt(value)),
        )
      }
      return h(
        'button',
        {
          type: 'button',
          // 稳定的"这是卡片"标记：分组标题也是 <button aria-expanded>（要能点开合），两者撞在同一个选择器 button[aria-expanded] 上会把组标题也算成卡片
          // ⇒ 给卡片一个自己的标记，选择器认这个标记，不猜语义属性（data-* 是给机器读的，正适合做测试/脚本的锚点）
          'data-sanji-card': e.id,
          onClick: props.onSelect,
          'aria-expanded': selected === true,
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            width: '100%',
            minWidth: 0,
            textAlign: 'left',
            padding: '10px 12px',
            cursor: 'pointer',
            borderRadius: RADIUS_CARD,
            border: '1px solid ' + (selected ? ACCENT : token('border-l1')),
            color: token('label-primary'),
          },
        },
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' } },
          h(
            'span',
            {
              // 卡片名被 ellipsis 截断时，悬停仍要能看到全名（长中文名会截断）
              title: String(e.name),
              style: { fontSize: 14, fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            },
            excerpt(e.name),
          ),
          statusChip(e.status, t),
        ),
        props.pending ? h('span', { style: { fontSize: 12, color: ACCENT } }, t('review.pending') + ' · ' + props.pending) : null,
        metadata(t('discovery.project'), e.project),
        metadata(t('discovery.scope'), e.scope),
        // 入口指针：有值才占一行（卡片要保持紧凑），未指定不在卡片上占位 —— 详情里那句「未指定」才是它该在的地方
        e.entry
          ? h(
              'div',
              { 'data-sanji-card-entry': e.id, style: { minWidth: 0, fontSize: 12 } },
              h(
                'code',
                {
                  title: String(e.entry),
                  style: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: token('label-secondary') },
                },
                excerpt(String(e.entry)),
              ),
            )
          : null,
        h(
          'div',
          { style: { display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, color: token('label-secondary') } },
          h('code', { style: { fontSize: 10, overflowWrap: 'anywhere' } }, e.namedDir || e.id),
          h('span', null, t('col.lastActive') + ' ' + fmtAt(e.lastActiveAt)),
          h('span', { style: { marginLeft: 'auto', color: ACCENT } }, t(selected ? 'finder.collapse' : 'finder.expand')),
        ),
      )
    }

    // 项目入模时已 trim，单个空格可区分未指定项目与全部项目（空串）。
    const NO_PROJECT = ' '
    function finderText(value) {
      return typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : ''
    }

    function finderRank(e, query, terms) {
      if (!query) return 0
      const id = finderText(e.id)
      const name = finderText(e.name)
      if (id === query) return 0
      if (name === query) return 1
      if (id.startsWith(query) || name.startsWith(query)) return 2
      const fields = [id, name, ...[e.project, e.scope, e.entry].map(finderText)]
      if (!terms.every(word => fields.some(field => field.includes(word)))) return -1
      if (terms.includes(id) || terms.includes(name)) return 3
      if (terms.every(word => id.includes(word) || name.includes(word))) return 4
      return terms.some(word => id.includes(word) || name.includes(word)) ? 5 : 6
    }

    function findEntities(all, filter, project, query, sort, ranked) {
      const terms = query.split(' ')
      const hits = []
      for (const e of all) {
        if (filter !== 'all' && filter !== e.status) continue
        if (project && (e.project || NO_PROJECT) !== project) continue
        const rank = finderRank(e, query, terms)
        if (rank < 0) continue
        const time = sort === 'created' ? msOf(e.createdAt) : msOf(e.lastActiveAt) || msOf(e.createdAt)
        hits.push({ e, rank, time })
      }
      hits.sort(function (a, b) {
        if (ranked && a.rank !== b.rank) return a.rank - b.rank
        if (sort === 'name') return String(a.e.name).localeCompare(String(b.e.name)) || compareEntityId(a.e.id, b.e.id)
        return b.time - a.time || compareEntityId(b.e.id, a.e.id)
      })
      return hits.map(hit => hit.e)
    }

    /** 面板正文：筛选条 + 看板 + 详情。 */
    function Board(props) {
      const t = props.t
      const model = props.model || { entities: [], counts: { total: 0, active: 0, closed: 0 } }
      // 「读到了，但跳过了几份坏账本」—— 空态要靠它把"读不到"与"是空的"分开（见下方空态）
      const skipped = typeof props.skipped === 'number' ? props.skipped : 0
      const [query, setQuery] = React.useState('')
      const searchInput = React.useRef(null)
      const hintId = React.useId()
      const searchLabel = t(props.named ? 'discovery.named' : 'discovery.current')
      const [project, setProject] = React.useState('')
      const [byDate, setByDate] = React.useState(false)
      const [searchSort, setSearchSort] = React.useState('relevance')
      function updateQuery(value) {
        setQuery(value)
        if (!value.trim()) setSearchSort('relevance')
      }
      function clearSearch() {
        updateQuery('')
        if (searchInput.current) searchInput.current.focus()
      }
      const [filter, setFilter] = React.useState(props.named ? 'all' : 'active')
      // 默认按「最近活动」：实体不再绑会话（ViewEntity 没有 sessionId），「最近会话」恒排不出区别，留着等于给一个假的排序选项
      const [sort, setSort] = React.useState('activity')
      const [selected, setSelected] = React.useState(null)
      /**
       * 折叠：默认只展开最新一组
       * 不能存"用户关掉了哪些"，那等于默认全开，与需求相反
       * ⇒ 正解：存"用户显式表态过的"，没表态的走默认；默认由位置决定（组已按日期倒序 ⇒ 第 0 组就是最新那组）
       * 默认值不能存进 state：筛选一变、组名一变，存下来的"哪组开着"就与实际组对不上；存显式表态则天然免疫
       */
      const [ymOpen, setYmOpen] = React.useState({})
      const [dayOpen, setDayOpen] = React.useState({})
      /**
       * 屏模型：一个 tab 内自己做切换条
       *
       * 两个屏：看板 / 时间线 —— 互斥，一次只渲染一个
       * 不要为谱系/目录单开屏：详情里的「消费来源 / 消费去向」两张表已经回答了"上下游是谁"，单开一屏是过度设计
       * 为什么是"一个 tab 内的屏"而不是"多个真 tab 类型"：每个宿主 tab 是一棵独立的 React 树 ⇒「当前在看哪个实体」就得靠模块级共享状态在树与树之间传递，而那正是会话 id 漂移的来源
       * 默认 'board'，看板是主屏；切换不动筛选状态（搜索/状态/日历对看板与时间线都生效，用户不用重设）
       */
      const [screen, setScreen] = React.useState('board')

      const all = model.entities || []
      const reviews = React.useMemo(() => new Map(all.map(e => [e, reviewNotes(e.events)])), [all])
      const lowered = finderText(query)
      const projects = React.useMemo(function () {
        const values = new Set(all.map(e => e.project || NO_PROJECT))
        if (values.size === 1 && values.has(NO_PROJECT)) return []
        return Array.from(values).sort((a, b) => a.localeCompare(b))
      }, [all])
      const selectedProject = projects.includes(project) ? project : ''
      const finding = !!(lowered || selectedProject)
      const grouped = byDate && !finding && screen === 'board'
      const order = lowered ? searchSort : sort
      const rows = React.useMemo(
        () => findEntities(all, filter, selectedProject, lowered, order === 'relevance' ? sort : order, order === 'relevance'),
        [all, filter, selectedProject, lowered, sort, order],
      )

      /**
       * 全局活动流：把所有实体的 events 拉平、按 at 倒序
       *
       * 纯前端聚合，不需要改快照
       * 数据源是 rows（已经筛过的），不是 all —— 看不到那个实体，就不该看到它的活动
       * pairs 复用 detailPairs（不另写一份人话映射），两份映射迟早会分叉
       * 消费事件不进入活动流（decisionEvents 过滤，与单实体决策历史同一判据）
       */
      const feedRows = React.useMemo(
        function () {
          if (screen !== 'timeline') return []
          const out = []
          for (const e of rows) {
            const evs = Array.isArray(e.events) ? e.events : []
            for (const ev of decisionEvents(evs)) {
              if (!ev || typeof ev !== 'object') continue
              const type = String(ev.type || '')
              out.push({
                id: e.id,
                name: e.name,
                at: ev.at,
                type: type,
                pairs: detailPairs(ev, t),
                // 与 Timeline 同一套配色（同一件事在两处长得一样）
                color:
                  type === 'init'
                    ? token('state-success-primary')
                    : type === 'mark'
                      ? token('state-warn-primary')
                      : type === 'note'
                        ? token('state-idle-primary')
                        : ACCENT,
              })
            }
          }
          // 倒序：最近发生的在前。同 at 的保持稳定（不靠 sort 的实现细节）
          out.sort(function (a, b) {
            const x = msOf(a.at)
            const y = msOf(b.at)
            if (y !== x) return y - x
            return String(a.id) < String(b.id) ? 1 : String(a.id) > String(b.id) ? -1 : 0
          })
          return out
        },
        [rows, t, screen],
      )

      // 两级分组：年月 → 日（A5-d）
      // 两级都显式按日期倒序，与「排序」解耦
      // 不能「边遍历排好序的 rows 边建 Map」⇒ 那样组的先后由排序结果决定：sort === 'name' 时年月组变成 2026-09 → 2026-08 → 2026-10（最新那个月被排到最后），日的先后同样会乱
      // 折叠（默认只展开最新一组）预设了组按时间倒序，组顺序跟着排序走时那个预设不成立，展开的那组不是最新的
      // ⇒ 语义定为：「排序」只管组内（卡片在同一个日里的先后），组与组的先后恒按日期
      const groups = React.useMemo(
        function () {
          if (!grouped) return []
          const byYm = new Map()
          for (const e of rows) {
            const g = groupOf(e.id)
            if (!byYm.has(g.ym)) byYm.set(g.ym, new Map())
            const days = byYm.get(g.ym)
            if (!days.has(g.day)) days.set(g.day, [])
            days.get(g.day).push(e)
          }
          const out = [...byYm.entries()].map(function (pair) {
            const days = [...pair[1].entries()]
              .map(function (d) {
                return { day: d[0], list: d[1] }
              })
              .sort(function (a, b) {
                return cmpGroupDesc(a.day, b.day)
              })
            const count = days.reduce(function (n, d) {
              return n + d.list.length
            }, 0)
            return { ym: pair[0], count: count, days: days }
          })
          out.sort(function (a, b) {
            return cmpGroupDesc(a.ym, b.ym)
          })
          return out
        },
        [rows, grouped],
      )

      /**
       * 详情贴着它自己的卡片渲染 —— 不是整个看板的最后一个兄弟节点
       *
       * 详情写在 Board 渲染的最末尾时，点最上面那张卡，详情出现在整个看板的最下面（跨过 3 个年月组、24 张卡，在 1400px 宽的窗口里相隔约 800px）；右栏只有约 420px，卡片网格退化成单列 ⇒ 选中与结果隔得更远
       * 正解：详情作为选中卡片的下一个兄弟节点插进同一个网格，并 gridColumn: '1 / -1' 横跨整行；网格是 repeat(auto-fill, minmax(200px,1fr))，一个跨全列的项塞不进半满的行 ⇒ 必然落到下一行
       * 连带的语义：详情跟着卡片走，卡片被筛掉 / 被折叠收起时详情一起消失；不能"详情独立于筛选"（在 all 里查、不在 rows 里查）⇒ 那会出现"卡片不在屏幕上，详情却还在下面挂着"
       * selected 这个状态本身不清理 ⇒ 把筛选清掉，同一张卡的详情会自己回来
       * 详情不能放进 EntityCard 里面 —— 卡片是 <button>，详情里可能有按钮 ⇒ 按钮套按钮是非法结构，所以只能是兄弟节点
       */
      const detailFor = function (e) {
        return h(EntityDetail, { key: (e.namedDir || e.id) + '\u00b7detail', t: t, entity: e, review: reviews.get(e), root: props.dataRoot, named: props.named, workspace: props.workspace, quote: props.quote, lookup: props.lookup, openFile: props.openFile })
      }

      function cardGrid(list) {
        return h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(200px, 100%), 1fr))', gap: 8 } },
          list.map(function (e) {
            const card = h(EntityCard, {
              pending: reviews.get(e).pending.length,
              query: lowered,
              key: e.id,
              t: t,
              entity: e,
              selected: selected === e.id,
              onSelect: function () {
                setSelected(selected === e.id ? null : e.id)
              },
            })
            return h(React.Fragment, { key: e.id }, card, selected === e.id ? detailFor(e) : null)
          }),
        )
      }
      const empty = rows.length === 0
      const feedback = empty
        ? t(all.length ? 'panel.emptyFiltered' : skipped ? 'discovery.unreadable' : props.named ? 'panel.emptyNamed' : 'panel.empty')
        : finding ? t('discovery.count').replace('{n}', String(rows.length)) : ''
      const selectStyle = {
        height: 28, minWidth: 0, maxWidth: '100%', padding: '0 6px', fontSize: 12, cursor: 'pointer',
        color: token('label-primary'), background: token('bg-layer-2'),
        border: '1px solid ' + token('border-l1'), borderRadius: RADIUS_SM,
      }

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        // 常驻提示：读到了但跳过了几份读不出来的账本
        // 不能只在「一个实体都没有」的空态里说，否则「有健康实体 + 有坏账本」时用户完全看不到少了几个 —— 静默少实体比报错更糟
        skipped > 0
          ? h(
              'div',
              {
                'data-sanji-skipped': String(skipped),
                style: {
                  fontSize: 12,
                  color: token('state-warn-primary'),
                  background: token('bg-layer-2'),
                  border: '1px solid ' + token('border-l1'),
                  borderRadius: RADIUS_SM,
                  padding: '6px 10px',
                },
              },
              t('panel.skippedBanner').replace('{n}', String(skipped)),
            )
          : null,
        // 屏切换（独占一行）
        // 必须单独一行（spec: entity-panel-screens「The screen switch occupies its own row」）：右栏只有 386px，把屏按钮挤进"排序 / 日历"那一行会让「时间线」被单独挤到第二行，且与"排序/日历"同一视觉层，看不出那是"换屏"
        // 这条判据与屏数无关：它守的是"换屏控件不与筛选控件混在一行"
        h(
          'div',
          {
            role: 'group',
            'aria-label': t('view.switch'),
            // 机器可读锚点：测试认它，不去猜按钮文本
            'data-sanji-screens': SCREENS.map((s) => s[0]).join(','),
            style: {
              display: 'flex',
              gap: 4,
              padding: 3,
              borderRadius: RADIUS_CARD,
              background: token('bg-layer-3'),
            },
          },
          SCREENS.map(function (pair) {
            const on = screen === pair[0]
            return h(
              'button',
              {
                key: pair[0],
                type: 'button',
                'aria-pressed': on,
                'data-sanji-screen': pair[0],
                onClick: function () {
                  setScreen(pair[0])
                },
                style: {
                  flex: '1 1 0',
                  minWidth: 0,
                  fontSize: 12.5,
                  // 不许同时写 font: 'inherit' 和 fontWeight（React 会警告）：font 是简写会把 fontWeight 一起重置，两个一起给会在每次重渲染刷 "Updating a style property during rerender (fontWeight) when a conflicting property is set (font)" 警告，会掩盖真问题
                  // ⇒ 逐项继承（只取真正需要继承的那几项）
                  fontFamily: 'inherit',
                  lineHeight: 'normal',
                  height: 30,
                  padding: '0 6px',
                  cursor: 'pointer',
                  border: 'none',
                  borderRadius: RADIUS_SM,
                  // 选中态：白底 + 加粗（与宿主自己的分段控件同一套语言）
                  background: on ? token('bg-layer-1') : 'transparent',
                  color: on ? token('label-primary') : token('label-secondary'),
                  fontWeight: on ? 600 : 400,
                  whiteSpace: 'nowrap',
                },
              },
              t(pair[1]),
            )
          }),
        ),
        // 筛选控件（看板与时间线两屏都要）
        // 不要给这组控件加屏条件（曾写成 screen === 'board' || screen === 'timeline' ? … : null）：那个条件是为只画一个实体的屏准备的，现在两屏都要这组控件 ⇒ 条件恒真，直接渲染
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h('input', {
            type: 'search',
            ref: searchInput,
            value: query,
            placeholder: t('finder.placeholder'),
            'aria-label': searchLabel,
            'aria-describedby': hintId,
            onChange: ev => updateQuery(ev.target.value),
            onKeyDown: function (ev) {
              if (ev.key !== 'Escape' || ev.nativeEvent.isComposing || !query) return
              ev.preventDefault()
              ev.stopPropagation()
              clearSearch()
            },
            style: {
              flex: '1 1 148px', minWidth: 0, boxSizing: 'border-box',
              height: 28, padding: '0 8px', fontSize: 12,
              color: token('label-primary'), background: 'transparent',
              border: '1px solid ' + token('border-l1'), borderRadius: RADIUS_SM,
            },
          }),
          query ? btn(t('discovery.clear'), clearSearch) : null,
          projects.length ? h('select', {
            'aria-label': t('discovery.project'),
            title: selectedProject === NO_PROJECT ? t('finder.unassigned') : selectedProject || t('finder.projects'),
            value: selectedProject,
            onChange: ev => setProject(ev.target.value),
            style: { ...selectStyle, flex: '1 1 96px', maxWidth: 'min(100%, 190px)', textOverflow: 'ellipsis' },
          },
            h('option', { value: '' }, t('finder.projects')),
            projects.map(p => h('option', { key: p, value: p }, p === NO_PROJECT ? t('finder.unassigned') : p)),
          ) : null,
          // 过滤：全部 / 在做 / 已了结
          h(
            'div',
            { role: 'group', 'aria-label': 'status filter', style: { display: 'flex', gap: 0 } },
            [
              ['all', t('filter.all')],
              ['active', t('filter.active')],
              ['closed', t('filter.closed')],
            ].map(function (pair) {
              const on = filter === pair[0]
              return h(
                'button',
                {
                  key: pair[0],
                  type: 'button',
                  'aria-pressed': on,
                  onClick: function () {
                    setFilter(pair[0])
                  },
                  style: {
                    fontSize: 12,
                    height: 28,
                    padding: '0 8px',
                    cursor: 'pointer',
                    color: on ? token('label-primary') : token('label-secondary'),
                    background: on ? token('bg-layer-2') : 'transparent',
                    border: '1px solid ' + token('border-l1'),
                    marginLeft: pair[0] === 'all' ? 0 : -1,
                    borderRadius: pair[0] === 'all' ? RADIUS_SM + ' 0 0 ' + RADIUS_SM : pair[0] === 'closed' ? '0 ' + RADIUS_SM + ' ' + RADIUS_SM + ' 0' : 0,
                    whiteSpace: 'nowrap',
                  },
                },
                pair[1],
              )
            }),
          ),
          screen === 'board' ? h('select', {
            value: order,
            'aria-label': 'sort',
            onChange: ev => (lowered ? setSearchSort : setSort)(ev.target.value),
            style: selectStyle,
          },
            lowered ? h('option', { value: 'relevance' }, t('finder.relevance')) : null,
            h('option', { value: 'activity' }, t('sort.activity')),
            h('option', { value: 'created' }, t('sort.created')),
            h('option', { value: 'name' }, t('sort.name')),
          ) : null,
          screen === 'board' && !finding ? h('label', {
            style: { display: 'flex', alignItems: 'center', gap: 4, height: 28, fontSize: 12, cursor: 'pointer' },
          },
            h('input', {
              type: 'checkbox', 'data-sanji-by-date': '', checked: byDate,
              onChange: ev => setByDate(ev.target.checked),
              style: { margin: 0, accentColor: ACCENT },
            }),
            t('finder.byDate'),
          ) : null,
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 4, fontSize: 12, color: token('label-secondary') } },
          h('span', { id: hintId }, t('discovery.hint').replace('{source}', searchLabel)),
          h('span', { role: 'status' }, feedback),
          empty && all.length ? btn(t('discovery.reset'), function () {
            setProject('')
            setFilter('all')
            clearSearch()
          }) : null,
        ),
        // 时间线视图（与看板互斥）
        // 这里用提前返回一个元素的写法（三元），不是"两个都渲染再藏一个"：藏起来那个仍在 DOM 里 ⇒ 测试会数到看不见的卡片
        screen === 'timeline'
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
                h('span', { style: { fontSize: 12, fontWeight: 500 } }, t('feed.title')),
                h(
                  'span',
                  { style: { fontSize: 11, color: token('label-secondary') } },
                  feedRows.length + ' ' + t('feed.count') + ' · ' + new Set(feedRows.map((r) => String(r.at || '').slice(0, 10))).size + ' ' + t('feed.dayCount'),
                ),
                // 不要写「（受上面的搜索 / 状态 / 筛选影响）」这类话：筛选控件就在正上方、选中态亮着，用户看得见自己在筛，再写一句"你看到的被筛过"是替用户复述他眼前的东西
              ),
              empty ? null : h(GlobalFeed, { t: t, rows: feedRows }),
            )
        // 分组看板（只在看板屏）
        //
        // 不能用 `screen === 'timeline' ? 流 : 看板` 这种 else 兜底：只有两个屏时它碰巧是对的，屏数一多切到其它屏会落到 else 分支 ⇒ 看板照旧渲染（「谱系屏里看板卡片仍在 DOM」= 17 张），而它不报错
        // ⇒ 显式判 `screen === 'board'`；不是看板屏就什么都不渲染
        // 只有两个屏时这个显式判与 "else" 等价，仍然不用 else：它正是因为"屏数一变就错"才改的，而"当前恰好只有两个屏"不是一个可以依赖的性质
        : empty || screen !== 'board'
          ? null
          : !grouped ? cardGrid(rows)
          : groups.map(function (g, gi) {
              const ym = g.ym
              const count = g.count
              // 一级（年月）折叠
              // 默认 = 只有第 0 组（最新那组）展开；组已按日期倒序 ⇒ gi === 0 就是最新那组；用户点过就用他的表态覆盖默认（ymOpen 里只存"显式表态过的"）
              const ymShut = ymOpen[ym] === undefined ? gi !== 0 : ymOpen[ym] === false
              return h(
                'div',
                { key: ym, style: { display: 'flex', flexDirection: 'column', gap: 10 } },
                // 一级：年月（整行可点，不是只有字可点 —— 命中区域大）
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-expanded': !ymShut,
                    onClick: function () {
                      setYmOpen(function (prev) {
                        const next = Object.assign({}, prev)
                        next[ym] = ymShut // 当前是收的就开、是开的就收
                        return next
                      })
                    },
                    style: {
                      display: 'flex',
                      alignItems: 'baseline',
                      gap: 8,
                      width: '100%',
                      textAlign: 'left',
                      padding: '2px 0',
                      paddingTop: gi === 0 ? 2 : 8,
                      border: 'none',
                      borderTop: gi === 0 ? 'none' : '1px solid ' + token('border-l1'),
                      marginTop: gi === 0 ? 0 : 4,
                      background: 'transparent',
                      cursor: 'pointer',
                      color: 'inherit',
                      font: 'inherit',
                    },
                  },
                  // 折叠指示：三角 + 组名 + 计数（收起时也看得到"那组有几个"）
                  h('span', { style: { fontSize: 9, color: token('label-tertiary'), width: 8 } }, ymShut ? '▶' : '▼'),
                  h('span', { style: { fontSize: 12, fontWeight: 500 } }, ym),
                  h('span', { style: { fontSize: 11, color: token('label-secondary') } }, count + ' 个'),
                ),
                // 二级：日（收起时整段不渲染）
                ymShut
                  ? null
                  : g.days.map(function (d, di) {
                      const day = d.day
                      const list = d.list
                      const dayKey = ym + '/' + day
                      // 二级同样的默认：最新那一天展开（di === 0），两层都以"最新"为准
                      const dayShut = dayOpen[dayKey] === undefined ? di !== 0 : dayOpen[dayKey] === false
                      return h(
                        'div',
                        { key: day, style: { display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 10 } },
                        h(
                          'button',
                          {
                            type: 'button',
                            'aria-expanded': !dayShut,
                            onClick: function () {
                              setDayOpen(function (prev) {
                                const next = Object.assign({}, prev)
                                next[dayKey] = dayShut
                                return next
                              })
                            },
                            style: {
                              display: 'flex',
                              alignItems: 'baseline',
                              gap: 6,
                              width: '100%',
                              textAlign: 'left',
                              padding: 0,
                              border: 'none',
                              background: 'transparent',
                              cursor: 'pointer',
                              color: 'inherit',
                              font: 'inherit',
                            },
                          },
                          h('span', { style: { fontSize: 8, color: token('label-tertiary'), width: 7 } }, dayShut ? '▶' : '▼'),
                          h('span', { style: { fontSize: 11, color: token('label-secondary') } }, day || UNDATED),
                          h('span', { style: { fontSize: 10, color: token('label-tertiary') } }, list.length + ' 个'),
                        ),
                        dayShut ? null : cardGrid(list),
                      )
                    }),
              )
            }),
        // 详情不在这里
        // 不能把它放在这个位置：那样它是最后一个兄弟节点 ⇒ 与选中的卡片隔着整个看板；由 detailFor 插在选中那张卡的紧后面
        // 不要在这里加常驻说明文字：「「去向」由下游账本的 sources 反推」是纯实现说明，「（已了结的默认不显示）」与看得见的筛选控件重复
        // 本注释标记必须留着：tools/mutate-check.mjs 用它当锚点（P-6 那条变异要"把详情挪回末尾"，靠这个位置定位），删了它那条变异会报"没生效"
      )
    }

    /**
     * 宽屏 View 头部的一行统计卡
     *
     * 口径不新增：直接用 model.counts 的 total/active/closed；窄栏 tab 不用它，仍走 EntitiesBody 那行单行摘要 —— 两个壳共用一个 body，只换头部
     * 卡片带 data-sanji-stat="<key>"，测试按结构数，不猜文案
     */
    function StatCards(props) {
      const t = props.t
      const counts = props.counts || {}
      const keys = ['total', 'active', 'closed']
      return h(
        'div',
        {
          'data-sanji-stats': 'wide',
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
            gap: 12,
            marginBottom: 4,
          },
        },
        keys.map(function (key) {
          const value = typeof counts[key] === 'number' ? counts[key] : 0
          return h(
            'div',
            {
              key: key,
              'data-sanji-stat': key,
              'data-sanji-stat-value': String(value),
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                padding: '12px 16px',
                borderRadius: RADIUS_CARD,
                background: token('bg-layer-2'),
                border: '1px solid ' + token('border-l1'),
                boxSizing: 'border-box',
              },
            },
            h(
              'span',
              { style: { fontSize: 22, lineHeight: '28px', fontWeight: 600, color: token('label-primary'), fontVariantNumeric: 'tabular-nums' } },
              String(value),
            ),
            h(
              'span',
              { style: { fontSize: 12, color: token('label-secondary') } },
              t('stat.' + key),
            ),
          )
        }),
      )
    }

    /** 面板外壳：读数据 + 刷新 + 自动订阅。 */
    function EntitiesBody(props) {
      const [named, setNamed] = React.useState(false)
      const { workspace, sessionId } = props
      const key = JSON.stringify([sessionId, workspace?.cwd, workspace?.hostId, workspace?.dataRoot, named])
      return h(EntityBrowser, { ...props, key, named, toggle: () => setNamed(!named) })
    }

    function EntityBrowser(props) {
      const t = props.t
      const [state, setState] = React.useState({ status: 'idle' })
      const [sessionTimes, setSessionTimes] = React.useState(new Map())
      const [auto, setAuto] = React.useState(true)

      const faceRef = React.useRef(props)
      faceRef.current = props
      const queue = React.useRef({ subscribing: true, active: null, timer: null, rerun: false }).current

      const run = React.useCallback(async function scan() {
        clearTimeout(queue.timer)
        queue.rerun = false
        queue.active?.abort()
        const ctl = new AbortController()
        queue.active = ctl
        const face = faceRef.current
        setState(prev => prev.status === 'ok' ? prev : { status: 'loading' })
        try {
          const r = await face.load(face.named, ctl.signal, queue.subscribing)
          if (ctl.signal.aborted) return
          if (!r?.model) {
            setState({ status: 'error', error: r?.error || 'error' })
            return
          }
          setState({ status: 'ok', model: r.model, dataRoot: r.dataRoot || '', skipped: r.skipped || 0, version: r.version })
          if (typeof face.sessionTimes === 'function') {
            const ids = (r.model.entities || []).map(e => e.sessionId).filter(Boolean)
            const times = await face.sessionTimes(ids)
            if (!ctl.signal.aborted) setSessionTimes(times || new Map())
          }
        } catch (e) {
          if (!ctl.signal.aborted) setState({ status: 'error', error: e?.message || String(e) })
        } finally {
          if (queue.active === ctl) {
            queue.active = null
            if (queue.rerun) scan()
          }
        }
      }, [queue])

      React.useEffect(() => {
        run()
        return () => queue.active?.abort()
      }, [run, queue])

      React.useEffect(() => {
        const watch = faceRef.current.watch
        if (!auto || state.status !== 'ok' || typeof watch !== 'function') return
        queue.subscribing = false
        const dispose = watch(() => {
          clearTimeout(queue.timer)
          queue.rerun = false
          queue.timer = setTimeout(() => {
            if (queue.active) queue.rerun = true
            else run()
          }, 400)
        }, state.dataRoot, state.version)
        return () => {
          dispose?.()
          clearTimeout(queue.timer)
          queue.rerun = false
          queue.subscribing = true
        }
      }, [auto, run, queue, state.dataRoot, state.status])

      const model = state.model
      const workspace = props.workspace
      const directory = workspace?.cwd.replace(/\/+$/, '').split('/').pop() || '/'
      const label = workspace?.hostId ? workspace.hostId + ' · ' + directory : directory
      // 「读到了，但跳过了几份坏账本」——空态要用它跟"真的是空的"分开
      const skipped = typeof state.skipped === 'number' ? state.skipped : 0
      const counts = (model && model.counts) || { total: 0, active: 0, closed: 0 }
      const head =
        state.status === 'ok'
          ? counts.total +
            ' 个实体（' +
            t('stat.active') +
            ' ' +
            counts.active +
            ' / ' +
            t('stat.closed') +
            ' ' +
            counts.closed +
            '）· ' +
            // 不要写「· 快照 <时间>」里的「快照」（界面里不该有解释性文字）：用户只想知道这份数据有多新，时间自己会说话
            // 同理 title（悬停）不能写「账本快照 · .sanji/view.json」：默认直读账本，根本不读 view.json ⇒ 悬停会显示一个不存在的文件名
            fmtAt(model.generatedAt)
          : state.status === 'loading'
            ? t('panel.loading')
            : state.status === 'idle'
              ? t('panel.waiting')
              : state.error

      // 宽屏 View 在工具行之前多一行统计卡；窄栏 tab 一个字都不变
      // 只在 status === 'ok' 时出 —— 读失败/加载中不该印一排 0 冒充"有数"（读不到与是空的必须分开表达）
      const statsRow =
        props.wide && state.status === 'ok'
          ? h(StatCards, { t: t, counts: counts })
          : null
      // 宽屏已有三项实体计数 ⇒ 工具行那句数字摘要会重复；只留时间戳（数据有多新）
      // 错误/加载/等待态仍用 head 原文 —— 那些话必须原样给用户看
      const headText =
        props.wide && state.status === 'ok' ? fmtAt(model.generatedAt) : head

      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        statsRow,
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h(
            'span',
            // tab 没有标题行 ⇒ 把"在读哪个快照"挂在统计行的 title 上（悬停可见，不丢信息、不占窄栏宽度）
            { title: t('panel.subtitle'), style: { color: token('label-secondary'), flex: 1, minWidth: 0, fontSize: 12 } },
            workspace ? h('strong', {
              'data-sanji-workspace': '',
              title: locationOf(workspace, workspace.dataRoot).path,
              style: { display: 'block', color: token('label-primary'), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, t('panel.workspace') + ' · ' + label) : null,
            headText,
            h('small', { style: { display: 'block', overflowWrap: 'anywhere', fontSize: 11 }, 'data-sanji-version': sanjiVersion }, 'Sanji ' + sanjiVersion),
          ),
          props.named ? h('strong', { style: { fontSize: 12 } }, t('panel.historical')) : null,
          btn(t(props.named ? 'panel.backCurrent' : 'panel.named'), props.toggle, t('panel.historical')),
          btn(auto ? t('panel.autoOn') : t('panel.autoOff'), function () {
            setAuto(!auto)
          }, t('panel.autoOn')),
          btn(t('panel.refresh'), run, t('panel.refresh'), true),
        ),
        state.status === 'error'
          ? h(
              'div',
              {
                style: {
                  fontSize: 12,
                  padding: '10px 12px',
                  borderRadius: RADIUS_CARD,
                  background: token('bg-layer-2'),
                  border: '1px solid ' + token('border-l1'),
                  color: token('label-secondary'),
                },
              },
              state.error,
            )
          : state.status !== 'ok' ? null : h(Board, {
              named: props.named,
              dataRoot: state.dataRoot,
              workspace, quote: props.quote,
              lookup: props.lookup,
              openFile: props.openFile,
              t: t,
              model: model || { entities: [], counts: counts },
              // 「读到了，但跳过了几份坏账本」—— 空态用它跟"真的是空的"分开表达
              skipped: skipped,
            }),
      )
    }

    // 面板正文（注册进 sidebar.right.pane.tab）
    /**
     * tab 正文
     *
     * tab 正文与 shell.overlay 弹窗形态的差别：外壳（标题行 / 关闭按钮 / 圆角 / 阴影）、Escape 关闭 + 遮罩点击 + 关闭按钮、宽度写死 min(1000px, 100%) 这些全归框架
     * ⇒ 选 tab 当形态，「风格不一致」那一类问题从根上消失
     *
     * sessionId 从哪来：renderSlot(seat, {}, …) 的 props 是空对象；inject 工厂第一个参数是 sessionId；standardProps 里就有 sessionId: SessionId ⇒ 这里是直接 prop，不需要 useSharedState
     * 本组件不许有"关着就不渲染"的早退 ⇒ 那会踩「hook 数必须恒定」的坑（Rendered more hooks than during the previous render）；没有早退，这个坑结构性消失
     */
    function EntitiesTab(props) {
      const t = translator(props)
      const sessionId = props.sessionId ?? props.readerSessionId
      const workspace = useWorkspace(props.useProjection)
      return h(
        'div',
        {
          // 撑满 tab：宿主给正文的是格子高度，内容区自己滚（否则长列表会把整列顶高）
          style: {
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            minWidth: 0,
            height: '100%',
            overflow: 'auto',
            boxSizing: 'border-box',
            // 右栏比弹窗窄得多 ⇒ 左右内边距收窄（弹窗那边是 24px）
            padding: '12px 12px 0',
            color: token('label-primary'),
          },
        },
        // toolbar（自动刷新 / 刷新）留在正文顶部 —— 框架的 tab 条不做业务控件
        h(EntitiesBody, {
          sessionId, workspace, t, quote: props.makeQuote?.(workspace),
          load: (named, signal, subscribing) => props.readView(named ? 'named' : undefined, workspace, signal, subscribing),
          sessionTimes: props.sessionTimes,
          watch: (onChange, root, version) => props.watch(onChange, root, workspace, version),
          lookup: (root, e, named, signal) => props.lookup(root, e, named, signal, workspace),
          openFile: path => props.openFile(path, t, workspace),
        }),
      )
    }

    /**
     * 主区 View 的包装壳（与「上下文」「编队」同一行、占满主区）
     *
     * 与 EntitiesTab 的唯一实质差别：那个槽的注入面由宿主用 inject(sessionId, actions) 工厂给；conversation.view 的活样板（dsh-context/lib/client.js）是纯组件，没有那个工厂，sessionId 是直接 prop
     * 两种壳共享会话内的读账本、查资料与文件预览；只有宿主传入会话的方式不同。
     * ctx 是 apply(ctx) 的参数 ⇒ 闭包拿得到，和 tab 那条路用的是同一个受限 ctx
     * 不给这个槽的 register options 加 inject 面 —— 那是 sidebar tab 的契约
     */
    function makeEntitiesView(ctx, watchView) {
      return function EntitiesView(props) {
        const t = translator(props)
        const sid = props.sessionId === undefined || props.sessionId === null ? null : String(props.sessionId)
        const workspace = useWorkspace(props.useProjection)
        const source =
          props.dataSource === 'snapshot' || props.dataSource === 'ledger' ? props.dataSource : undefined
        return h(
          'div',
          {
            'data-sanji-view': 'wide',
            style: {
              display: 'flex',
              flexDirection: 'column',
              height: '100%',
              minHeight: 0,
              boxSizing: 'border-box',
              padding: '20px 24px',
              overflow: 'auto',
              color: token('label-primary'),
            },
          },
          h(EntitiesBody, {
            sessionId: sid, workspace, wide: true, t, quote: conversationQuote(ctx, sid, workspace),
            lookup: (root, e, named, signal) => readMaterials(ctx, sid, root, e, named, signal, workspace),
            openFile: path => openInSidebar(ctx, sid, path, t, workspace),
            load: (named, signal, subscribing) => readView(ctx, sid, named ? 'named' : source, workspace, signal, subscribing),
            sessionTimes: ids => readSessionTimes(ctx, ids),
            watch: (onChange, root, version) => watchView(sid, onChange, root, workspace, version),
          }),
        )
      }
    }

    return {
      // 服务以冒号注册，客户端调用仍使用 ctx.remote.workspaceFiles。
      inject: [
        'slots',
        'locale',
        'remote',
        'remote:workspaceFiles',
        'remote:session',
        'sessions',
        'conversation',
        'sidebarRight',
        // tab 类型注册表（两阶段注册的第①阶段用它）
        'sidebarRightTabs',
      ],
      apply(ctx) {
        // 文案：走 locale 服务。失败也不静默（Console 里留一行 + 组件有中文兜底）
        try {
          if (ctx.locale && typeof ctx.locale.register === 'function') {
            ctx.effect(function () {
              return ctx.locale.register(NS, { zh: ZH, en: EN })
            }, 'sanji-entities: dictionaries')
          }
        } catch (e) {
          console.error('sanji-entities: locale 字典注册失败（文案退化为内建中文）', e)
        }

        // 悬停 / 焦点态的样式：注册时注入一次（它不随任何一次渲染变化，不必放进 effect）
        ensureStyle()

        function watchView(sessionId, onChange, dataRoot, workspace, version) {
          const { ns } = namespaceOf(ctx)
          if (!sessionId || !workspace || !ns) return () => {}
          const ctl = new AbortController()
          let timer
          const poll = async () => {
            if (ctl.signal.aborted) return
            await onChange()
            if (!ctl.signal.aborted) timer = setTimeout(poll, 15000)
          }
          async function pump() {
            try {
              const sc = scopedWf(ns, sessionId, workspace)
              const path = (dataRoot || workspace.dataRoot || DEFAULT_ROOT) + '/' + VIEW_FILE
              for await (const frame of sc.changes(path, ctl.signal)) {
                if (ctl.signal.aborted) return
                if (frame?.ok === false) break
                if ((frame?.value ?? frame)?.kind === 'ready') {
                  // 只补扫首次读取与监听就绪之间错过的写入。
                  const current = await viewVersion(sc, path, ctl.signal)
                  if (ctl.signal.aborted || (current !== undefined && current === version)) continue
                  version = current
                }
                onChange()
              }
            } catch {}
            if (!ctl.signal.aborted) timer = setTimeout(poll, 15000)
          }
          if (typeof ns.changes === 'function') pump()
          else timer = setTimeout(poll, 15000)
          return () => {
            ctl.abort()
            clearTimeout(timer)
          }
        }

        /**
         * tab 类型注册（第①阶段） —— 静态声明，返回 disposer
         *
         * 依据三条互相独立：散文规格 dsh-client-ui-sidebar-right/README.zh.md 的「扩展席位」一节、活样板 dsh-client-ui-sidebar-files/lib/client.js 的 filesDefinition、机器可读目录 cordis_inspect_query(Slots.listSubTree)
         * 不给 patterns：README 原文「资源类型给出 patterns……页类型——引导页、文件树——不给出模式，按 kind 打开」，我们是页类型（实体看板不是一个"资源"）
         * id 与 kind 都必须唯一：「同一 id 的第二次注册会 throw」⇒ 用包名；「kind 上的其它任何撞名都 throw」⇒ 取带点的 sanji.entities 进一步避让
         * 不声明 keepMounted：声明它会让正文在切走再切回时保留；不声明 ⇒ 切回来重新挂载 = 重新读一次快照，这是想要的"免费刷新"
         * 不做标题席位（sidebar.right.pane.tab.title）：可选，README 原文「未注册标题时使用打开时保存的文本」⇒ title() 文本会被捕获，够用
         * guide 的真相：不要相信「恰好 1 个引导入口 ⇒ tab 条的「+」直接打开我们的页」，两句都错
         *   ① defaultSeed(tabs) 判的是 tabs.guide()，而它是 refresh() 里 cached.flatMap(d => d.guide ?? []) —— 把所有已注册类型的引导入口汇总后再判"是不是只有一个" ⇒ 不是"我这一个"，是全局
         *   ② 宿主自己就注册了 3 个（sidebar-files 的 workspace(10) · sidebar-terminal 的 new(20) · sidebar-browser 的 new(30)）⇒ 加上我们的就是 4 个 ⇒ only !== undefined && others.length === 0 永远为假 ⇒ defaultSeed 恒为 GUIDE_KIND（引导页）
         *   ③ tab 条的「+」也根本不看入口数：intentsFor 里 addTab: (paneId) => openTab(GUIDE_KIND, { paneId, revealIfOpened: false }) 写死打开引导页
         *   ⇒ 点「+」看到的是引导页（列出全部 4 个入口的胶囊），用户再点我们的胶囊才进来；没有 guide 入口，我们在引导页上根本不会出现
         *   MAX_DESCRIBED_ENTRIES = 4：4 个刚好是上限（entries.length <= 4 才显示描述）⇒ 再多一个入口，所有胶囊的描述都会消失
         */
        const TAB_ID = '@sanji/dsh-ui-entities'
        const TAB_KIND = 'sanji.entities'

        ctx.effect(function () {
          return ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            title: function () {
              // 这个文本在打开时捕获进 tab 记录 ⇒ 之后换语言不会改已开的 chip（README 原文）
              return translator(null)('panel.title')
            },
            guide: [
              {
                id: 'entities',
                // 避开宿主已用的 order：sidebar-files=10 · sidebar-terminal=20 · sidebar-browser=30，取 15 落在"文件"与"终端"之间且不撞任何一个
                // 不要用 20：与 terminal 完全同号 —— 排序不稳定，sort((l,r) => l.order - r.order) 对同号项的相对次序不保证
                order: 15,
                title: function () {
                  return translator(null)('guide.title')
                },
                description: function () {
                  return translator(null)('guide.description')
                },
              },
            ],
          })
        }, 'sanji-entities: tab type')

        // 面板正文 —— 第②阶段注册（keyed 席位，key = 上面那个 id）
        ctx.slots.inject('sidebar.right.pane.tab', function () {
          return ctx.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              // README 原文：「id 同时也是该类型正文与标题注册时用的 key」
              key: TAB_ID,
              locale: NS,
              inject(sessionId, actions) {
                const sid = sessionId == null ? null : String(sessionId)
                const picked = actions?.dataSource
                const source = picked === 'snapshot' || picked === 'ledger' ? picked : undefined
                return {
                  readerSessionId: sid,
                  makeQuote: workspace => conversationQuote(ctx, sid, workspace),
                  readView: (override, workspace, signal, subscribing) => readView(ctx, sid, override || source, workspace, signal, subscribing),
                  sessionTimes: ids => readSessionTimes(ctx, ids),
                  watch: (onChange, root, workspace, version) => watchView(sid, onChange, root, workspace, version),
                  lookup: (root, e, named, signal, workspace) => readMaterials(ctx, sid, root, e, named, signal, workspace),
                  openFile: (path, t, workspace) => openInSidebar(ctx, sid, path, t || translator(null), workspace),
                }
              },
            },
            EntitiesTab,
          )
        })

        // 主区 View（与「上下文」「编队」同一行，占满主区）
        // 活样板 dsh-context/lib/client.js：slots.inject('conversation.view', () => slots.register({name, id, order, locale, label}, Component)) —— 没有 inject 面工厂，sessionId 是组件的直接 prop
        // order 取 40：宿主/第三方已用 20（上下文）· 30（编队），取更大的值落在它们之后，且不与任何一个撞号（同号排序不稳定）
        ctx.slots.inject('conversation.view', function () {
          return ctx.slots.register(
            {
              name: 'conversation.view',
              id: 'sanji.entities.view',
              order: 40,
              locale: NS,
              label: function () {
                return translator(null)('view.tab')
              },
            },
            makeEntitiesView(ctx, watchView),
          )
        })
      },
    }
  },
})
