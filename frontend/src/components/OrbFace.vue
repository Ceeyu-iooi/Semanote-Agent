<template>
        <span class="orb-core" aria-hidden="true"><i/><i/></span>
        <span class="orbit" v-for="n in 3" :key="n" aria-hidden="true">
          <i v-for="k in 9" :key="k" :style="{transform:'rotate('+(40*k+n*9)+'deg) translateY('+(19+n)+'px)',opacity:k/10}"/>
        </span>
      </template>
