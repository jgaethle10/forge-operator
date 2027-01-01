`timescale 1ns/1ps
module tb_epu;
 reg clk=0,rst=1,ts=0,gs=0,valid=0;
 reg [127:0] a=0,b=0,weights=0;
 reg [15:0] length=0,mask=0;
 reg signed [7:0] x=0;
 wire tb,td,gb,gd,ready;
 wire [511:0] c,result;
 epu_tile tile(.clk(clk),.rst(rst),.start(ts),.a(a),.b(b),.busy(tb),.done(td),.c(c));
 gemv16 gemv(.clk(clk),.rst(rst),.start(gs),.length(length),.mask(mask),.valid(valid),.x(x),.weights(weights),.ready(ready),.busy(gb),.done(gd),.result(result));
 always #5 clk=~clk;
 reg [31:0] rng=32'h30372027;
 integer tile_cases=0,gemv_cases=0,stalls=0;
 function automatic [31:0] next_rng(input [31:0] s);
  reg [31:0] q;
  begin q=s^(s<<13);q=q^(q>>17);next_rng=q^(q<<5);end
 endfunction
 task tick; begin @(posedge clk); #1;end endtask
 task check_tile(input [127:0] av,bv);
  integer i,j,k,aa,bb,acc;
  reg [511:0] want,old;
  begin
   for(i=0;i<4;i=i+1) for(j=0;j<4;j=j+1) begin
    acc=0;
    for(k=0;k<4;k=k+1) begin
     aa=$signed(av[8*(4*i+k)+:8]);bb=$signed(bv[8*(4*k+j)+:8]);acc=acc+aa*bb;
    end
    want[32*(4*i+j)+:32]=acc;
   end
   old=c;a=av;b=bv;ts=1;tick();
   if(tb!==1||td!==0||c!==old) $fatal(1,"tile accept");
   a=~av;b=~bv;ts=0;
   for(k=0;k<10;k=k+1) begin
    ts=(k==3);tick();
    if(k<9 && (tb!==1||td!==0||c!==old)) $fatal(1,"tile premature");
   end
   ts=0;
   if(tb!==0||td!==1||c!==want) $fatal(1,"tile result %0d",tile_cases);
   tick();if(td!==0||c!==want) $fatal(1,"tile retention");
   tile_cases=tile_cases+1;
  end
 endtask
 task check_gemv(input integer n,input [15:0] m,input integer pattern);
  integer k,i,xx,ww;
  integer sums[0:15];
  reg [511:0] old,want;
  begin
   for(i=0;i<16;i=i+1) sums[i]=0;
   old=result;length=n;mask=m;gs=1;valid=0;tick();
   if(gb!==1||ready!==1||gd!==0||result!==old) $fatal(1,"gemv accept");
   // Change command bus during execution; accepted mask and length must persist.
   length=1;mask=~m;
   for(k=0;k<n;k=k+1) begin
    rng=next_rng(rng);
    if(rng[1:0]==0) begin
     valid=0;gs=1;tick();stalls=stalls+1;
     if(gb!==1||ready!==1||gd!==0||result!==old) $fatal(1,"gemv stall");
    end
    rng=next_rng(rng);x=rng[7:0];
    if(pattern==1||pattern==3) x=-128;
    if(pattern==2) x=127;
    xx=$signed(x);
    for(i=0;i<16;i=i+1) begin
     rng=next_rng(rng);weights[8*i+:8]=rng[7:0];
     if(pattern==1) weights[8*i+:8]=8'h80;
     if(pattern==2||pattern==3) weights[8*i+:8]=8'h7f;
     ww=$signed(weights[8*i+:8]);
     if(m[i]) sums[i]=sums[i]+xx*ww;
    end
    gs=1;valid=1;tick();
    if(k<n-1 && (gb!==1||ready!==1||gd!==0||result!==old)) $fatal(1,"gemv premature");
   end
   gs=0;valid=0;
   for(i=0;i<16;i=i+1) want[32*i+:32]=sums[i];
   if(gb!==0||ready!==0||gd!==1||result!==want) $fatal(1,"gemv result %0d",gemv_cases);
   tick();if(gd!==0||result!==want) $fatal(1,"gemv retention");
   gemv_cases=gemv_cases+1;
  end
 endtask
 integer i,j,k,n;
 reg [127:0] av,bv;
 reg [15:0] m;
 initial begin
  tick();rst=0;tick();
  if(tb!==0||td!==0||c!==0||gb!==0||gd!==0||result!==0||ready!==0) $fatal(1,"reset");
  check_tile({16{8'h80}},{16{8'h80}});
  check_tile({16{8'h80}},{16{8'h7f}});
  check_tile({16{8'h7f}},{16{8'h7f}});
  for(i=0;i<16;i=i+1) for(j=0;j<16;j=j+1) begin
   av=0;bv=0;av[8*i+:8]=8'h80;bv[8*j+:8]=8'h7f;check_tile(av,bv);
  end
  for(k=0;k<10000;k=k+1) begin
   for(i=0;i<16;i=i+1) begin rng=next_rng(rng);av[8*i+:8]=rng[7:0];rng=next_rng(rng);bv[8*i+:8]=rng[7:0];end
   check_tile(av,bv);
  end
  length=0;mask=1;gs=1;tick();if(gb!==0||gd!==0||ready!==0) $fatal(1,"zero length");
  length=1;mask=0;tick();if(gb!==0||gd!==0||ready!==0) $fatal(1,"zero mask");
  gs=0;
  for(i=0;i<16;i=i+1) check_gemv(1,16'h1<<i,0);
  for(k=0;k<2048;k=k+1) begin
   rng=next_rng(rng);n=1+int'(rng[5:0]);rng=next_rng(rng);m=rng[15:0];if(m==0)m=1;
   check_gemv(n,m,0);
  end
  check_gemv(65535,16'hffff,1);check_gemv(65535,16'hffff,2);check_gemv(65535,16'hffff,3);
  ts=1;gs=1;length=3;mask=1;tick();
  ts=0;gs=0;valid=1;tick();rst=1;tick();
  if(tb!==0||td!==0||c!==0||gb!==0||gd!==0||result!==0||ready!==0) $fatal(1,"reset abort");
  rst=0;valid=0;tick();check_tile(0,0);check_gemv(1,1,0);
  $display("RTL_PASS tile_cases=%0d gemv_cases=%0d stall_edges=%0d",tile_cases,gemv_cases,stalls);
  $finish;
 end
 initial begin #20000000;$fatal(1,"watchdog");end
endmodule
