`timescale 1ns/1ps
module tb_mmio;
 reg clk=0,rst=1,req_valid=0,req_write=0;
 reg [7:0] req_addr=0;reg [31:0] req_wdata=0;
 wire req_ready,req_error;wire [31:0] req_rdata;
 epu_mmio dut(.*);
 always #5 clk=~clk;
 task access(input bit wr,input [7:0] addr,input [31:0] value,input bit err,input [31:0] expected);
  begin
   @(negedge clk);req_valid=1;req_write=wr;req_addr=addr;req_wdata=value;
   #1;if(req_ready!==1||req_error!==err||(!wr&&!err&&req_rdata!==expected)) $fatal(1,"MMIO mismatch addr=%h got=%h err=%b",addr,req_rdata,req_error);
   @(posedge clk);#1;req_valid=0;
  end
 endtask
 task wr(input [7:0] a,input [31:0] v,input bit e);begin access(1,a,v,e,0);end endtask
 task rd(input [7:0] a,input [31:0] v,input bit e);begin access(0,a,0,e,v);end endtask
 task sample(input [7:0] x,input [7:0] w);begin wr(16,{24'd0,x},0);wr(20,{24'd0,w},0);wr(24,0,0);wr(28,0,0);wr(32,0,0);wr(36,1,0);end endtask
 initial begin
  repeat(2) @(posedge clk);@(negedge clk);rst=0;
  rd(12,32'h45505531,0);rd(64,0,1);wr(0,1,1);wr(8,32'h00010002,0);wr(0,1,0);wr(0,1,1);wr(8,0,1);wr(36,1,1);wr(16,256,1);
  sample(8'h80,8'h7f);wr(36,1,1);rd(64,0,1);sample(8'h80,8'h80);
  rd(4,1,0);rd(4,2,0);rd(64,128,0);rd(68,0,0);rd(64,128,0);
  wr(0,1,0);rd(64,0,1);@(negedge clk);rst=1;@(posedge clk);@(negedge clk);rst=0;rd(4,0,0);rd(8,0,0);
  wr(8,32'h00010001,0);wr(0,1,0);sample(8'h80,8'h7f);rd(4,1,0);rd(4,2,0);rd(64,32'hffffc080,0);
  $display("MMIO_RTL_PASS");$finish;
 end
 initial begin #100000;$fatal(1,"timeout");end
endmodule
